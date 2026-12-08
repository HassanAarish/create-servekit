import { createServiceApp, isDBConnected } from "@microservices-backend/shared";
import { createAuthService } from "./auth.service.js";
import { authRoutes } from "./routes.js";

/** Builds the app without connecting to anything, so tests can pass their own broker. */
export function createApp({ env, logger, broker }) {
  const auth = createAuthService({ env, broker, logger });
  return createServiceApp({
    env,
    logger,
    health: { db: isDBConnected, broker: broker.isConnected },
    routes: (app) => app.use("/api/v1/auth", authRoutes({ env, auth })),
  });
}
