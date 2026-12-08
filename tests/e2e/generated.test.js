/**
 * Slow: installs generated projects with npm, pnpm and yarn, and runs their own
 * checks (lint, format and tests). Run with: npm run test:e2e
 * pnpm and yarn come from Corepack (bundled with Node), so they needn't be installed.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { scaffold } from "../../src/scaffold.js";

const tmp = await mkdtemp(path.join(os.tmpdir(), "servekit-e2e-"));
after(() => rm(tmp, { recursive: true, force: true }));

// NODE_TEST_CONTEXT would make the project's own test run report to this runner instead of printing.
const { NODE_TEST_CONTEXT: _ignored, ...baseEnv } = process.env;
const shims = path.join(tmp, "bin");
const env = {
  ...baseEnv,
  NODE_ENV: "",
  COREPACK_ENABLE_DOWNLOAD_PROMPT: "0",
  PATH: `${shims}${path.delimiter}${process.env.PATH}`,
};
const sh = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, env, encoding: "utf8", stdio: "pipe" });

const latest = (pkg) => execFileSync("npm", ["view", pkg, "version"], { encoding: "utf8" }).trim();

before(async () => {
  // pnpm and yarn commands that Corepack provides, in a folder of our own.
  await mkdir(shims, { recursive: true });
  execFileSync("corepack", ["enable", "--install-directory", shims, "pnpm", "yarn"]);
});

const CASES = [
  { pm: "npm", features: ["auth", "docker", "tests"] }, // everything
  { pm: "npm", features: ["tests"] }, // no auth: the app and env tests must still pass
  { pm: "npm", features: ["auth"] }, // auth without tests
  { pm: "npm", features: [] }, // the bare minimum
  { pm: "pnpm", features: ["auth", "docker", "tests"] },
  { pm: "yarn", features: ["auth", "docker", "tests"] },
];

for (const { pm, features } of CASES) {
  describe(`${pm}: generated project with ${features.join("+") || "no features"}`, { timeout: 300_000 }, async () => {
    const name = `e2e-${pm}-${features.join("-") || "none"}`;
    const dir = path.join(tmp, name);
    const version = pm === "npm" ? undefined : latest(pm === "pnpm" ? "pnpm" : "@yarnpkg/cli-dist");
    await scaffold({ targetDir: dir, projectName: name, features, packageManager: { name: pm, version } });

    test("installs", () => sh(pm, ["install"], dir));
    test("lints and is formatted", () => {
      sh(pm, ["run", "lint"], dir);
      sh(pm, ["run", "format:check"], dir);
    });
    if (features.includes("tests")) {
      test("its tests pass", () => {
        const out = sh(pm, ["test"], dir);
        assert.match(out, /# pass \d+/);
        assert.match(out, /# fail 0/);
      });
    }
  });
}
