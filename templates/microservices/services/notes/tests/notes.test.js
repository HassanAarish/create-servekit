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
import { notesEnv } from "../src/env.js";
import { Note } from "../src/note.model.js";

// The MongoDB server the tests run. Pinned: 8.3+ (mongodb-memory-server 12's default) does not start on
// Windows 10. Raise it on purpose, not through a dependency update (see the README).
const MONGODB_VERSION = "8.2.11";

let mongo, broker, api;
before(async () => {
  mongo = await MongoMemoryServer.create({ binary: { version: MONGODB_VERSION } });
  const env = loadEnv(notesEnv, {
    NODE_ENV: "test",
    NOTES_MONGO_URI: mongo.getUri("notes-test"),
    // @feature broker-rabbitmq
    RABBITMQ_URL: "amqp://unused",
    // @end
    // @feature broker-kafka
    KAFKA_BROKERS: "localhost:9094",
    // @end
  });
  const logger = createLogger("test", { LOG_LEVEL: "silent", NODE_ENV: "test", isTest: true });
  await connectDB(env.NOTES_MONGO_URI, logger);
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
});

// The gateway passes the signed-in user in this header.
const as = (userId) => ({ "x-user-id": userId });

describe("notes API", () => {
  test("needs a signed-in user", async () => {
    const res = await api().get("/api/v1/notes");
    assert.equal(res.status, 401);
    assert.equal(res.body.data.code, "NO_TOKEN");
  });

  test("create, list, read and delete your own notes", async () => {
    const created = await api().post("/api/v1/notes").set(as("user-1")).send({ title: " Groceries ", body: "Milk" });
    assert.equal(created.status, 201);
    const { id } = created.body.data.note;
    assert.equal(created.body.data.note.title, "Groceries");

    const list = await api().get("/api/v1/notes").set(as("user-1"));
    assert.deepEqual(
      list.body.data.notes.map((n) => n.id),
      [id],
    );
    assert.equal((await api().get(`/api/v1/notes/${id}`).set(as("user-1"))).status, 200);
    assert.equal((await api().delete(`/api/v1/notes/${id}`).set(as("user-1"))).status, 200);
    assert.equal((await api().get(`/api/v1/notes/${id}`).set(as("user-1"))).status, 404);
  });

  test("other people's notes look like missing ones", async () => {
    const { body } = await api().post("/api/v1/notes").set(as("user-1")).send({ title: "Private" });
    const id = body.data.note.id;
    assert.equal((await api().get(`/api/v1/notes/${id}`).set(as("user-2"))).status, 404);
    assert.equal((await api().delete(`/api/v1/notes/${id}`).set(as("user-2"))).status, 404);
    assert.deepEqual((await api().get("/api/v1/notes").set(as("user-2"))).body.data.notes, []);
    assert.equal((await api().get("/api/v1/notes/not-an-id").set(as("user-1"))).status, 404);
  });

  test("validates input", async () => {
    const res = await api().post("/api/v1/notes").set(as("user-1")).send({ title: "" });
    assert.equal(res.status, 422);
    assert.ok(res.body.data.details.title);
  });
});

describe("events", () => {
  test("user.registered creates one welcome note, even when delivered twice", async () => {
    const event = { userId: "user-9", email: "ada@example.com", name: "Ada" };
    await broker.deliver(EVENTS.USER_REGISTERED, event);
    await broker.deliver(EVENTS.USER_REGISTERED, event, { attempt: 2 });
    const notes = await Note.find({ userId: "user-9" });
    assert.equal(notes.length, 1);
    assert.equal(notes[0].kind, "welcome");
    assert.equal(notes[0].title, "Welcome, Ada!");

    const res = await api().get("/api/v1/notes").set(as("user-9"));
    assert.equal(res.body.data.notes[0].title, "Welcome, Ada!");
  });

  test("a unique index backs this up when two deliveries arrive at the same time", async () => {
    const index = (await Note.collection.indexes()).find((i) => i.name === "one_welcome_note");
    assert.ok(index, "the one_welcome_note index exists");
    assert.equal(index.unique, true);
    await Note.create({ userId: "user-5", title: "Welcome", kind: "welcome" });
    await assert.rejects(Note.create({ userId: "user-5", title: "Welcome again", kind: "welcome" }), { code: 11000 });
  });
});
