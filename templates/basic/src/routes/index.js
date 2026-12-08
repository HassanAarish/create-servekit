import { readdir } from "node:fs/promises";
import { Router } from "express";

/**
 * Mounts every *.routes.js file in this folder at /<name>:
 *   auth.routes.js   → /api/v1/auth
 *   health.routes.js → /api/v1/health
 * To add a feature, create posts.routes.js exporting a Router: it's mounted at /api/v1/posts.
 */
const router = Router();

const files = (await readdir(import.meta.dirname)).filter((file) => file.endsWith(".routes.js")).sort();
for (const file of files) {
  const { default: routes } = await import(`./${file}`);
  if (routes) router.use(`/${file.replace(/\.routes\.js$/, "")}`, routes);
}

export default router;
