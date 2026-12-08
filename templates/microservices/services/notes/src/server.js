import { connectDB, createLogger, createBroker, disconnectDB, runService } from "@microservices-backend/shared";
import { createApp } from "./app.js";
import { loadNotesEnv } from "./env.js";

const env = loadNotesEnv();
const logger = createLogger("notes", env);

const broker = createBroker({
  // @feature broker-rabbitmq
  url: env.RABBITMQ_URL,
  // @end
  // @feature broker-kafka
  brokers: env.KAFKA_BROKERS,
  // @end
  service: "notes",
  logger,
});
const app = createApp({ env, logger, broker }); // registers the event handlers before connecting
try {
  await connectDB(env.NOTES_MONGO_URI, logger);
  await broker.connect();
} catch (err) {
  logger.fatal({ err }, "Startup failed");
  process.exit(1);
}

runService({ app, port: env.NOTES_PORT, logger, onShutdown: [() => broker.close(), disconnectDB] });
