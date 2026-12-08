import { Router } from "express";
import { isDBConnected } from "../config/db.js";
import { send } from "../utils/response.js";

// GET /api/v1/health: for load balancers, uptime monitors and Docker's HEALTHCHECK.
const router = Router();

router.get("/", (_req, res) => {
  const db = isDBConnected();
  return send(res, {
    status: db ? 200 : 503,
    message: db ? "OK" : "Database unavailable",
    data: {
      status: db ? "ok" : "degraded",
      db: db ? "connected" : "disconnected",
      uptime: Math.round(process.uptime()),
    },
  });
});

export default router;
