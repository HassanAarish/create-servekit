import express from "express";
import helmet from "helmet";
import { errorHandler, notFound, send } from "./errors.js";
import { createHttpLogger } from "./logger.js";

/**
 * The Express app every service starts from: security headers, request logging,
 * JSON bodies, GET /health, and the standard 404 and error responses.
 *
 *   createServiceApp({ env, logger, health: { db: isDBConnected }, routes: (app) => app.use("/api/v1/notes", notes) })
 */
export function createServiceApp({ env, logger, health = {}, routes }) {
  const app = express();
  app.disable("x-powered-by");
  app.use(createHttpLogger(logger));
  app.use(helmet());
  app.use(express.json({ limit: "100kb" }));

  // Internal health check, used by Docker and by the gateway's combined health check.
  app.get("/health", (_req, res) => {
    const checks = Object.fromEntries(Object.entries(health).map(([name, check]) => [name, check() ? "up" : "down"]));
    const ok = Object.values(checks).every((state) => state === "up");
    send(res, { status: ok ? 200 : 503, message: ok ? "OK" : "Unhealthy", data: checks });
  });

  routes(app);

  app.use(notFound);
  app.use(errorHandler(env));
  return app;
}

/**
 * Starts a service and shuts it down gracefully: on SIGTERM/SIGINT it stops accepting
 * requests, lets those in flight finish, then runs `onShutdown` (close the broker and
 * the database). Crashes are logged and exit, so Docker or the platform restarts it.
 */
export function runService({ app, port, logger, onShutdown = [] }) {
  process.on("unhandledRejection", (err) => {
    logger.fatal({ err }, "Unhandled promise rejection");
    process.exit(1);
  });
  process.on("uncaughtException", (err) => {
    logger.fatal({ err }, "Uncaught exception");
    process.exit(1);
  });

  const server = app.listen(port, () => logger.info(`Listening on http://localhost:${port}`));

  let shuttingDown = false;
  for (const signal of ["SIGTERM", "SIGINT"]) {
    process.on(signal, () => {
      if (shuttingDown) return;
      shuttingDown = true;
      logger.info({ signal }, "Shutting down");
      setTimeout(() => process.exit(1), 10_000).unref();
      server.close(async () => {
        for (const step of onShutdown)
          await Promise.resolve(step()).catch((err) => logger.error({ err }, "Shutdown step failed"));
        process.exit(0);
      });
      server.closeIdleConnections();
    });
  }
  return server;
}
