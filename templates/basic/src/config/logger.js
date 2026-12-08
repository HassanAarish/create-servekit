import { randomUUID } from "node:crypto";
import { pino } from "pino";
import { pinoHttp } from "pino-http";
import { env } from "./env.js";

/** pino-pretty is a dev dependency, so it's missing in production installs (e.g. the Docker image). */
function isInstalled(name) {
  try {
    import.meta.resolve(name);
    return true;
  } catch {
    return false;
  }
}

/**
 * Structured JSON logs (pino). Pretty and colourful in development, JSON elsewhere
 * so log platforms can parse them. Secrets are redacted before anything is written.
 */
export const logger = pino({
  level: env.LOG_LEVEL ?? (env.isTest ? "silent" : env.isDevelopment ? "debug" : "info"),
  base: { env: env.NODE_ENV },
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: { level: (label) => ({ level: label }) },
  redact: {
    paths: ["req.headers.authorization", "req.headers.cookie", "*.password", "*.token", "*.passwordHash"],
    censor: "[redacted]",
  },
  ...(env.isDevelopment &&
    isInstalled("pino-pretty") && {
      transport: { target: "pino-pretty", options: { colorize: true, ignore: "pid,hostname,env" } },
    }),
});

const QUIET_PATHS = new Set(["/api/v1/health"]);

/**
 * One log line per request: 4xx as warn, 5xx as error. Each request gets an ID
 * (or keeps the caller's X-Request-Id), returned in the X-Request-Id header and
 * included in error responses, so a user's error report can be matched to the logs.
 */
export const httpLogger = pinoHttp({
  logger,
  genReqId: (req, res) => {
    const incoming = req.headers["x-request-id"];
    const id = typeof incoming === "string" && /^[\w-]{1,128}$/.test(incoming) ? incoming : randomUUID();
    res.setHeader("X-Request-Id", id);
    return id;
  },
  autoLogging: { ignore: (req) => QUIET_PATHS.has(req.url.split("?")[0]) },
  customLogLevel: (req, res, err) => (err || res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info"),
  serializers: {
    req: (req) => ({ id: req.id, method: req.method, url: req.url }),
    res: (res) => ({ statusCode: res.statusCode }),
  },
});
