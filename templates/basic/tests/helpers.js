import "./setup-env.js";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { createApp } from "../src/app.js";
import { connectDB, disconnectDB } from "../src/config/db.js";
// @feature auth
import { User } from "../src/models/user.model.js";
import { signToken } from "../src/utils/token.js";
// @end

// The MongoDB server the tests run. Pinned: 8.3+ (mongodb-memory-server 12's default) does not start on
// Windows 10. Raise it on purpose, not through a dependency update (see the README).
const MONGODB_VERSION = "8.2.11";

/**
 * Starts an in-memory MongoDB (downloaded once, then cached) and the app.
 * Call in before(); call the returned stop() in after().
 */
export async function startTestApp() {
  const mongo = await MongoMemoryServer.create({ binary: { version: MONGODB_VERSION } });
  await connectDB(mongo.getUri("test"));
  await mongoose.syncIndexes(); // unique indexes exist before tests rely on them
  const app = createApp();
  return {
    api: () => request(app),
    /** Empties the database, e.g. in beforeEach(). */
    reset: async () => {
      await mongoose.connection.db.dropDatabase();
      await mongoose.syncIndexes();
    },
    stop: async () => {
      await disconnectDB();
      await mongo.stop();
    },
  };
}
// @feature auth

let counter = 0;

/** Creates a user directly in the database. Returns { user, token, password }. */
export async function createUser(overrides = {}) {
  counter += 1;
  const password = overrides.password ?? "correct-horse-battery";
  const user = await User.create({ name: "Test User", email: `user${counter}@example.com`, ...overrides, password });
  return { user, password, token: signToken(user) };
}
// @end
