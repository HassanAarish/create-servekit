import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import { httpLogger } from "./config/logger.js";
import { errorHandler, notFound } from "./middlewares/error.js";
import { ApiError } from "./utils/ApiError.js";
import routes from "./routes/index.js";

/**
 * Builds the Express app without starting a server or connecting to the database,
 * so tests can use it directly. server.js does the wiring.
 */
export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  if (env.TRUST_PROXY !== undefined) app.set("trust proxy", env.TRUST_PROXY); // real client IPs behind a proxy

  app.use(httpLogger);
  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        // Requests without an Origin (mobile apps, curl, server-to-server) aren't affected by CORS.
        if (!origin || env.CORS_ORIGINS.includes(origin) || (!env.isProduction && env.CORS_ORIGINS.length === 0)) {
          return callback(null, true);
        }
        callback(ApiError.forbidden("Origin not allowed by CORS.", { code: "CORS" }));
      },
    }),
  );

  // Add raw-body routes (e.g. payment webhooks) here, before the JSON parser.

  app.use(express.json({ limit: "100kb" }));
  app.use(express.urlencoded({ extended: false, limit: "100kb" }));

  app.use("/api/v1", routes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
