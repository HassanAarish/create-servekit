import { connectDB, createLogger, createRabbitBroker, disconnectDB, runService } from "@microservices-backend/shared";
import { createApp } from "./app.js";
import { loadAuthEnv } from "./env.js";

const env = loadAuthEnv();
const logger = createLogger("auth", env);

const broker = createRabbitBroker({ url: env.RABBITMQ_URL, service: "auth", logger });
try {
  await connectDB(env.AUTH_MONGO_URI, logger);
  await broker.connect();
} catch (err) {
  logger.fatal({ err }, "Startup failed");
  process.exit(1);
}

runService({
  app: createApp({ env, logger, broker }),
  port: env.AUTH_PORT,
  logger,
  onShutdown: [() => broker.close(), disconnectDB],
});
