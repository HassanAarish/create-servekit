import { readdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Router } from "express";

/**
 * Mounts every *.routes.js file in this folder and its subfolders, using the file's path:
 *   auth.routes.js          → /api/v1/auth
 *   health.routes.js        → /api/v1/health
 *   admin/users.routes.js   → /api/v1/admin/users
 * To add a feature, create posts.routes.js exporting a Router: it's mounted at /api/v1/posts.
 */
export async function mountRoutes(router, folder, prefix = "") {
  const entries = (await readdir(folder, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const fullPath = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      await mountRoutes(router, fullPath, `${prefix}/${entry.name}`);
    } else if (entry.name.endsWith(".routes.js")) {
      const { default: routes } = await import(pathToFileURL(fullPath).href);
      if (routes) router.use(`${prefix}/${entry.name.replace(/\.routes\.js$/, "")}`, routes);
    }
  }
  return router;
}

const router = await mountRoutes(Router(), import.meta.dirname);

export default router;
