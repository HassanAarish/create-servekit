import { randomUUID } from "node:crypto";
import { pino } from "pino";
import { pinoHttp } from "pino-http";

/** pino-pretty is a dev dependency, so it's missing in production installs (e.g. Docker images). */
function isInstalled(name) {
  try {
    import.meta.resolve(name);
    return true;
  } catch {
    return false;
  }
}

/**
 * Structured JSON logs, with the service's name on every line so logs from all
 * services can be read together. Pretty in development; secrets are redacted.
 */
export function createLogger(service, env) {
  return pino({
    level: env.LOG_LEVEL ?? (env.isTest ? "silent" : env.isDevelopment ? "debug" : "info"),
    base: { service, env: env.NODE_ENV },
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
}

/**
 * One log line per request. The request ID comes from the X-Request-Id header when the
 * gateway (or a caller) sent one, so a request can be followed through every service.
 */
export function createHttpLogger(logger) {
  return pinoHttp({
    logger,
    genReqId: (req, res) => {
      const incoming = req.headers["x-request-id"];
      const id = typeof incoming === "string" && /^[\w-]{1,128}$/.test(incoming) ? incoming : randomUUID();
      res.setHeader("X-Request-Id", id);
      return id;
    },
    autoLogging: { ignore: (req) => req.url.split("?")[0].endsWith("/health") },
    customLogLevel: (req, res, err) =>
      err || res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info",
    serializers: {
      req: (req) => ({ id: req.id, method: req.method, url: req.url }),
      res: (res) => ({ statusCode: res.statusCode }),
    },
  });
}
