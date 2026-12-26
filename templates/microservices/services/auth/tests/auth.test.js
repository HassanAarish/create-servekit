import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import {
  EVENTS,
  connectDB,
  createLogger,
  createMemoryBroker,
  disconnectDB,
  loadEnv,
} from "@microservices-backend/shared";
import { createApp } from "../src/app.js";
import { authEnv } from "../src/env.js";

// The MongoDB server the tests run. Pinned: 8.3+ (mongodb-memory-server 12's default) does not start on
// Windows 10. Raise it on purpose, not through a dependency update (see the README).
const MONGODB_VERSION = "8.2.11";

let mongo, broker, api;
before(async () => {
  mongo = await MongoMemoryServer.create({ binary: { version: MONGODB_VERSION } });
  const env = loadEnv(authEnv, {
    NODE_ENV: "test",
    AUTH_MONGO_URI: mongo.getUri("auth-test"),
    // @feature broker-rabbitmq
    RABBITMQ_URL: "amqp://unused",
    // @end
    // @feature broker-kafka
    KAFKA_BROKERS: "localhost:9094",
    // @end
    JWT_SECRET: "test-secret-that-is-at-least-32-characters-long",
  });
  const logger = createLogger("test", { LOG_LEVEL: "silent", NODE_ENV: "test", isTest: true });
  await connectDB(env.AUTH_MONGO_URI, logger);
  broker = createMemoryBroker();
  const app = createApp({ env, logger, broker });
  api = () => request(app);
});
after(async () => {
  await disconnectDB();
  await mongo.stop();
});
beforeEach(async () => {
  await mongoose.connection.db.dropDatabase();
  await mongoose.syncIndexes();
  broker.published.length = 0;
});

const signup = (body = {}) =>
  api()
    .post("/api/v1/auth/signup")
    .send({ name: "Ada", email: "ada@example.com", password: "a-long-password", ...body });

describe("signup", () => {
  test("creates the account, returns a token and publishes user.registered", async () => {
    const res = await signup({ email: "Ada@Example.com" });
    assert.equal(res.status, 201);
    assert.equal(res.body.data.user.email, "ada@example.com");
    assert.equal(res.body.data.user.password, undefined);
    assert.ok(res.body.data.token);
    assert.deepEqual(broker.published, [
      {
        event: EVENTS.USER_REGISTERED,
        payload: { userId: res.body.data.user.id, email: "ada@example.com", name: "Ada" },
      },
    ]);
  });

  test("the account is still created if the broker is down", async () => {
    const publish = broker.publish;
    broker.publish = async () => {
      throw new Error("The broker is not connected");
    };
    try {
      assert.equal((await signup()).status, 201);
    } finally {
      broker.publish = publish;
    }
  });

  test("an email can only be used once, and input is validated", async () => {
    await signup();
    const dup = await signup({ email: "ADA@example.com" });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.data.code, "EMAIL_TAKEN");
    const bad = await api().post("/api/v1/auth/signup").send({ email: "nope", password: "short" });
    assert.equal(bad.status, 422);
    assert.deepEqual(Object.keys(bad.body.data.details).sort(), ["email", "name", "password"]);
  });
});

describe("login and me", () => {
  test("login checks the password, with the same answer for unknown emails", async () => {
    await signup();
    const ok = await api().post("/api/v1/auth/login").send({ email: "ada@example.com", password: "a-long-password" });
    assert.equal(ok.status, 200);
    assert.ok(ok.body.data.token);
    const wrong = await api().post("/api/v1/auth/login").send({ email: "ada@example.com", password: "wrong-password" });
    const unknown = await api()
      .post("/api/v1/auth/login")
      .send({ email: "who@example.com", password: "wrong-password" });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.message, unknown.body.message);
  });

  test("/me uses the user the gateway passes on", async () => {
    const { body } = await signup();
    assert.equal((await api().get("/api/v1/auth/me")).status, 401);
    const me = await api().get("/api/v1/auth/me").set("x-user-id", body.data.user.id);
    assert.equal(me.status, 200);
    assert.equal(me.body.data.user.email, "ada@example.com");
  });

  test("health reports the database and the broker", async () => {
    const res = await api().get("/health");
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data, { db: "up", broker: "up" });
  });
});
