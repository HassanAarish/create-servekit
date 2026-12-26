import "./setup-env.js"; // routes/index.js also loads the app's own routes, which read the settings
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import express, { Router } from "express";
import request from "supertest";
import { mountRoutes } from "../src/routes/index.js";

// Route files that answer with their own name, in a throwaway folder.
const files = {
  "health.routes.js": "health",
  "notes.txt": "not a route",
  "admin/users.routes.js": "admin users",
  "admin/reports/daily.routes.js": "daily report",
};

let folder, app;
before(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "routes-"));
  for (const [file, name] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(folder, file)), { recursive: true });
    await writeFile(path.join(folder, file), `export default (req, res) => res.json({ name: ${JSON.stringify(name)} });\n`);
  }
  app = express().use("/api/v1", await mountRoutes(Router(), folder));
});
after(() => rm(folder, { recursive: true, force: true }));

describe("route mounting", () => {
  test("a *.routes.js file is mounted at its name", async () => {
    assert.equal((await request(app).get("/api/v1/health")).body.name, "health");
  });

  test("files in subfolders are mounted with the folder as a prefix", async () => {
    assert.equal((await request(app).get("/api/v1/admin/users")).body.name, "admin users");
    assert.equal((await request(app).get("/api/v1/admin/reports/daily")).body.name, "daily report");
  });

  test("other files are ignored", async () => {
    assert.equal((await request(app).get("/api/v1/notes")).status, 404);
  });
});
