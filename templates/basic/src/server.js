import { createApp } from "./app.js";
import { connectDB, disconnectDB } from "./config/db.js";
import { env } from "./config/env.js";
import { logger } from "./config/logger.js";

const SHUTDOWN_TIMEOUT_MS = 10_000;

// A promise nobody awaited or an exception nobody caught leaves the process in an
// unknown state: log it and exit, so the process manager restarts the app cleanly.
process.on("unhandledRejection", (err) => {
  logger.fatal({ err }, "Unhandled promise rejection");
  process.exit(1);
});
process.on("uncaughtException", (err) => {
  logger.fatal({ err }, "Uncaught exception");
  process.exit(1);
});

try {
  await connectDB();
} catch (err) {
  logger.fatal({ err }, "Could not connect to MongoDB, exiting");
  process.exit(1);
}

const server = createApp().listen(env.PORT, () => {
  logger.info(`API listening on http://localhost:${env.PORT}/api/v1`);
});

// Graceful shutdown: stop accepting connections, let requests in flight finish,
// close MongoDB, then exit. Force the exit if it takes too long.
let shuttingDown = false;
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "Shutting down");
    setTimeout(() => {
      logger.error("Shutdown timed out, forcing exit");
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS).unref();
    server.close(async () => {
      await disconnectDB().catch(() => {});
      process.exit(0);
    });
    server.closeIdleConnections();
  });
}
