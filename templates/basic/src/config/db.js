import mongoose from "mongoose";
import { env } from "./env.js";
import { logger } from "./logger.js";

/** Connects to MongoDB. Throws on failure; server.js decides what to do. */
export async function connectDB(uri = env.MONGO_URI) {
  const conn = await mongoose.connect(uri, {
    // Fail fast when MongoDB is unreachable instead of leaving requests hanging.
    serverSelectionTimeoutMS: 10_000,
    connectTimeoutMS: 10_000,
  });
  logger.info({ db: conn.connection.name }, "MongoDB connected");
  conn.connection.on("disconnected", () => logger.warn("MongoDB disconnected"));
  conn.connection.on("reconnected", () => logger.info("MongoDB reconnected"));
  conn.connection.on("error", (err) => logger.error({ err }, "MongoDB connection error"));
  return conn;
}

export async function disconnectDB() {
  await mongoose.connection.close();
  logger.info("MongoDB connection closed");
}

/** True while the connection is open. Used by the health check. */
export const isDBConnected = () => mongoose.connection.readyState === 1;
