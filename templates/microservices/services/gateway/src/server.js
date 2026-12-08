import { createLogger, runService } from "@microservices-backend/shared";
import { createApp } from "./app.js";
import { loadGatewayEnv } from "./env.js";

const env = loadGatewayEnv();
const logger = createLogger("gateway", env);

runService({ app: createApp({ env, logger }), port: env.GATEWAY_PORT, logger });
