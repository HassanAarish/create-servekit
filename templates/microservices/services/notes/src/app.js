import { createServiceApp, isDBConnected } from "@microservices-backend/shared";
import { registerEventHandlers } from "./events.js";
import { notesRoutes } from "./routes.js";

/** Builds the app and registers the event handlers, without connecting to anything. */
export function createApp({ env, logger, broker }) {
  registerEventHandlers(broker, logger);
  return createServiceApp({
    env,
    logger,
    health: { db: isDBConnected, broker: broker.isConnected },
    routes: (app) => app.use("/api/v1/notes", notesRoutes()),
  });
}
