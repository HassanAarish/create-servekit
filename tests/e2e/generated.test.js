/**
 * Slow: installs generated projects and runs their own checks (tests, lint, format).
 * Run with: npm run test:e2e
 */
import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { scaffold } from "../../src/scaffold.js";

const tmp = await mkdtemp(path.join(os.tmpdir(), "servekit-e2e-"));
after(() => rm(tmp, { recursive: true, force: true }));

// NODE_TEST_CONTEXT would make the project's own test run report to this runner instead of printing.
const { NODE_TEST_CONTEXT: _ignored, ...cleanEnv } = process.env;
const npm = (args, cwd) =>
  execFileSync("npm", args, { cwd, encoding: "utf8", stdio: "pipe", env: { ...cleanEnv, NODE_ENV: "" } });

const COMBOS = [
  ["auth", "docker", "tests"], // everything
  ["tests"], // no auth: the app and env tests must still pass
  ["auth"], // auth without tests
  [], // the bare minimum
];

for (const features of COMBOS) {
  describe(`generated project with ${features.join("+") || "no features"}`, { timeout: 300_000 }, async () => {
    const name = `e2e-${features.join("-") || "none"}`;
    const dir = path.join(tmp, name);
    await scaffold({ targetDir: dir, projectName: name, template: "basic", features });

    test("installs", () => npm(["install", "--no-audit", "--no-fund"], dir));
    test("lints and is formatted", () => {
      npm(["run", "lint"], dir);
      npm(["run", "format:check"], dir);
    });
    if (features.includes("tests")) {
      test("its tests pass", () => {
        const out = npm(["test"], dir);
        assert.match(out, /# pass \d+/);
        assert.match(out, /# fail 0/);
      });
    }
  });
}
