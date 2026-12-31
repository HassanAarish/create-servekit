import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import request from "supertest";
import { errorHandler } from "../src/errors.js";
import { createRateLimiter, MINUTE } from "../src/rate-limit.js";

function appWith(limiter) {
  const app = express();
  app.use(limiter);
  app.get("/", (_req, res) => res.json({ ok: true }));
  app.use(errorHandler({ isProduction: true }));
  return app;
}

test("a limited request gets a 429 in the usual error shape, with the standard headers", async () => {
  const app = appWith(createRateLimiter({ env: { isTest: true }, windowMs: MINUTE, limit: 2, relaxInTests: false }));
  for (let i = 0; i < 2; i += 1) assert.equal((await request(app).get("/")).status, 200);

  const blocked = await request(app).get("/");
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.success, false);
  assert.equal(blocked.body.data.code, "TOO_MANY_REQUESTS");
  assert.ok(blocked.headers["ratelimit-policy"]);
});

test("in tests the limit is relaxed unless asked otherwise", async () => {
  const app = appWith(createRateLimiter({ env: { isTest: true }, windowMs: MINUTE, limit: 1 }));
  for (let i = 0; i < 3; i += 1) assert.equal((await request(app).get("/")).status, 200);
});

test('per: "user" counts each account separately', async () => {
  const app = express();
  app.use((req, _res, next) => {
    req.user = { id: req.get("x-user") };
    next();
  });
  app.use(createRateLimiter({ env: { isTest: false }, windowMs: MINUTE, limit: 1, per: "user" }));
  app.get("/", (_req, res) => res.json({ ok: true }));
  app.use(errorHandler({ isProduction: true }));

  assert.equal((await request(app).get("/").set("x-user", "a")).status, 200);
  assert.equal((await request(app).get("/").set("x-user", "a")).status, 429);
  assert.equal((await request(app).get("/").set("x-user", "b")).status, 200);
});
