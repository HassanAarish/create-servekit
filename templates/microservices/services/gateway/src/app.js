import cors from "cors";
import express from "express";
import helmet from "helmet";
import { createProxyMiddleware } from "http-proxy-middleware";
import {
  ApiError,
  createHttpLogger,
  createRateLimiter,
  errorHandler,
  MINUTE,
  notFound,
  send,
} from "@microservices-backend/shared";
import { authenticate } from "./authenticate.js";
import { routesFor } from "./services.js";

/**
 * The gateway: the only service with a public port. It handles CORS, security headers,
 * rate limiting and login tokens in one place, then forwards each request to the
 * service that owns its path. Request bodies aren't parsed here: they're streamed through.
 */
export function createApp({ env, logger }) {
  const app = express();
  app.disable("x-powered-by");
  if (env.TRUST_PROXY !== undefined) app.set("trust proxy", env.TRUST_PROXY);

  app.use(createHttpLogger(logger));
  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || env.CORS_ORIGINS.includes(origin) || (!env.isProduction && env.CORS_ORIGINS.length === 0)) {
          return callback(null, true);
        }
        callback(ApiError.forbidden("Origin not allowed by CORS.", { code: "CORS" }));
      },
    }),
  );
  // 300 requests a minute per client across the whole API; a blocked request gets the usual 429 shape.
  app.use(createRateLimiter({ env, windowMs: MINUTE, limit: 300 }));

  const routes = routesFor(env);

  // GET /api/v1/health: the gateway and every service it routes to.
  app.get("/api/v1/health", async (_req, res) => {
    const results = await Promise.all(
      routes.map(async ({ name, target }) => {
        const ok = await fetch(new URL("/health", target), { signal: AbortSignal.timeout(2_000) })
          .then((r) => r.ok)
          .catch(() => false);
        return [name, ok ? "up" : "down"];
      }),
    );
    const services = Object.fromEntries(results);
    const ok = Object.values(services).every((state) => state === "up");
    send(res, {
      status: ok ? 200 : 503,
      message: ok ? "OK" : "Some services are down",
      data: { gateway: "up", services },
    });
  });

  for (const route of routes) {
    app.use(
      route.path,
      authenticate({ secret: env.JWT_SECRET, required: route.auth === "required" }),
      (req, _res, next) => {
        req.headers["x-request-id"] = req.id; // so the service logs the same request ID
        next();
      },
      createProxyMiddleware({
        target: route.target,
        changeOrigin: true,
        proxyTimeout: 10_000,
        // Express removes the mount path from req.url; put it back so services see the full path.
        pathRewrite: (path) => `${route.path}${path === "/" ? "" : path}`,
        on: {
          error: (err, req, res) => {
            logger.error({ err, service: route.name }, "Service unavailable");
            if (!res.headersSent) {
              res.writeHead(502, { "content-type": "application/json" });
              res.end(
                JSON.stringify({
                  success: false,
                  message: `The ${route.name} service is unavailable. Please try again shortly.`,
                  data: { code: "SERVICE_UNAVAILABLE" },
                  requestId: req.id,
                }),
              );
            }
          },
        },
      }),
    );
  }

  app.use(notFound);
  app.use(errorHandler(env));
  return app;
}
