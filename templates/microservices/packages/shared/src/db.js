import mongoose from "mongoose";

/**
 * Connects this service to its own database. Each service owns its data: other
 * services never read it directly, they ask through the API or react to events.
 */
export async function connectDB(uri, logger) {
  const conn = await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000, connectTimeoutMS: 10_000 });
  logger.info({ db: conn.connection.name }, "MongoDB connected");
  conn.connection.on("disconnected", () => logger.warn("MongoDB disconnected"));
  conn.connection.on("reconnected", () => logger.info("MongoDB reconnected"));
  conn.connection.on("error", (err) => logger.error({ err }, "MongoDB connection error"));
  return conn;
}

export const disconnectDB = () => mongoose.connection.close();

export const isDBConnected = () => mongoose.connection.readyState === 1;
