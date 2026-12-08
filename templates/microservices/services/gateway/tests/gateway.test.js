import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { createLogger, loadEnv } from "@microservices-backend/shared";
import { createApp } from "../src/app.js";
import { gatewayEnv } from "../src/env.js";

const SECRET = "test-secret-that-is-at-least-32-characters-long";

/** A stand-in service that echoes what the gateway sent it. */
function echoService(name) {
  const app = express();
  app.use(express.json());
  app.get("/health", (_req, res) => res.json({ success: true }));
  app.all("/{*path}", (req, res) =>
    res.json({
      service: name,
      method: req.method,
      path: req.originalUrl,
      userId: req.get("x-user-id") ?? null,
      role: req.get("x-user-role") ?? null,
      requestId: req.get("x-request-id") ?? null,
      body: req.body ?? null,
    }),
  );
  return new Promise((resolve) => {
    const server = app.listen(0, () => resolve(server));
  });
}

let auth, notes, api;
const url = (server) => `http://127.0.0.1:${server.address().port}`;

before(async () => {
  auth = await echoService("auth");
  notes = await echoService("notes");
  const env = loadEnv(gatewayEnv, { NODE_ENV: "test", JWT_SECRET: SECRET, AUTH_URL: url(auth), NOTES_URL: url(notes) });
  const app = createApp({ env, logger: createLogger("test", { LOG_LEVEL: "silent", NODE_ENV: "test", isTest: true }) });
  api = () => request(app);
});
after(() => {
  auth.close();
  notes.close();
});

const token = (claims = { sub: "user-1", role: "user" }, options = {}) =>
  jwt.sign(claims, SECRET, { expiresIn: "1h", ...options });

describe("routing", () => {
  test("forwards each path to its service, with the full path, body and a request ID", async () => {
    const res = await api().post("/api/v1/auth/signup?x=1").send({ email: "ada@example.com" });
    assert.equal(res.status, 200);
    assert.equal(res.body.service, "auth");
    assert.equal(res.body.path, "/api/v1/auth/signup?x=1");
    assert.deepEqual(res.body.body, { email: "ada@example.com" });
    assert.ok(res.body.requestId);
    assert.equal(res.headers["x-request-id"], res.body.requestId, "the same ID is logged by both");

    const list = await api().get("/api/v1/notes").set("authorization", `Bearer ${token()}`);
    assert.deepEqual([list.body.service, list.body.path], ["notes", "/api/v1/notes"]);
  });

  test("unknown paths are a 404 from the gateway itself", async () => {
    const res = await api().get("/api/v1/nope");
    assert.equal(res.status, 404);
    assert.equal(res.body.data.code, "NOT_FOUND");
  });
});

describe("authentication", () => {
  test("required routes need a valid token", async () => {
    assert.equal((await api().get("/api/v1/notes")).body.data.code, "NO_TOKEN");
    assert.equal(
      (await api().get("/api/v1/notes").set("authorization", "Bearer nope")).body.data.code,
      "INVALID_TOKEN",
    );
    const expired = token({ sub: "user-1" }, { expiresIn: -10 });
    assert.equal(
      (await api().get("/api/v1/notes").set("authorization", `Bearer ${expired}`)).body.data.code,
      "TOKEN_EXPIRED",
    );
  });

  test("a valid token is passed on as the user", async () => {
    const res = await api()
      .get("/api/v1/notes")
      .set("authorization", `Bearer ${token({ sub: "user-7", role: "admin" })}`);
    assert.deepEqual([res.body.userId, res.body.role], ["user-7", "admin"]);
  });

  test("clients can't pretend to be someone else with the identity headers", async () => {
    const spoofed = await api().get("/api/v1/auth/me").set("x-user-id", "admin-1").set("x-user-role", "admin");
    assert.deepEqual([spoofed.body.userId, spoofed.body.role], [null, null]);

    const mixed = await api()
      .get("/api/v1/notes")
      .set("authorization", `Bearer ${token({ sub: "user-1", role: "user" })}`)
      .set("x-user-id", "admin-1");
    assert.equal(mixed.body.userId, "user-1");
  });
});

describe("health and failures", () => {
  test("combined health lists every service", async () => {
    const res = await api().get("/api/v1/health");
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data, { gateway: "up", services: { auth: "up", notes: "up" } });
  });

  test("a service that's down gives a clear 502 and shows in health", async () => {
    const env = loadEnv(gatewayEnv, {
      NODE_ENV: "test",
      JWT_SECRET: SECRET,
      AUTH_URL: url(auth),
      NOTES_URL: "http://127.0.0.1:9",
    });
    const app = createApp({
      env,
      logger: createLogger("test", { LOG_LEVEL: "silent", NODE_ENV: "test", isTest: true }),
    });
    const res = await request(app).get("/api/v1/notes").set("authorization", `Bearer ${token()}`);
    assert.equal(res.status, 502);
    assert.equal(res.body.data.code, "SERVICE_UNAVAILABLE");
    const health = await request(app).get("/api/v1/health");
    assert.equal(health.status, 503);
    assert.equal(health.body.data.services.notes, "down");
  });
});
