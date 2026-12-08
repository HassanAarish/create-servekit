/**
 * Slow: installs generated projects with npm, pnpm and yarn, runs their own checks
 * (lint, format and tests), and starts one the way a user would.
 * Run with: npm run test:e2e
 * pnpm and yarn come from Corepack (bundled with Node), so they needn't be installed.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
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
  YARN_ENABLE_IMMUTABLE_INSTALLS: "false", // a new project has no lock file yet
  PATH: `${shims}${path.delimiter}${process.env.PATH}`,
};

/** Runs a command; on failure, the error shows everything it printed. */
function sh(cmd, args, cwd) {
  try {
    return execFileSync(cmd, args, { cwd, env, encoding: "utf8", stdio: "pipe" });
  } catch (error) {
    const output = `${error.stdout ?? ""}\n${error.stderr ?? ""}`.trim().split("\n").slice(-60).join("\n");
    throw new Error(`${cmd} ${args.join(" ")} failed (exit ${error.status}):\n${output}`, { cause: error });
  }
}

const latest = (pkg) => execFileSync("npm", ["view", pkg, "version"], { encoding: "utf8" }).trim();

before(async () => {
  // pnpm and yarn commands that Corepack provides, in a folder of our own.
  await mkdir(shims, { recursive: true });
  execFileSync("corepack", ["enable", "--install-directory", shims, "pnpm", "yarn"]);
});

const CASES = [
  { pm: "npm", features: ["auth", "docker", "tests"], start: true }, // everything, and run it
  { pm: "npm", features: ["tests"] }, // no auth: the app and env tests must still pass
  { pm: "npm", features: ["auth"] }, // auth without tests
  { pm: "npm", features: [] }, // the bare minimum
  { pm: "pnpm", features: ["auth", "docker", "tests"] },
  { pm: "yarn", features: ["auth", "docker", "tests"] },
  // The brokers themselves are tested in CI's Docker jobs; here the tests use an in-memory one.
  { pm: "npm", template: "microservices", broker: "rabbitmq", features: ["tests"] },
  { pm: "npm", template: "microservices", broker: "rabbitmq", features: [] },
  { pm: "npm", template: "microservices", broker: "kafka", features: ["tests"] },
  { pm: "pnpm", template: "microservices", broker: "rabbitmq", features: ["tests"] },
  { pm: "yarn", template: "microservices", broker: "kafka", features: ["tests"] },
];

for (const { pm, template = "basic", broker, features, start } of CASES) {
  const label = `${pm}: ${template}${broker ? ` (${broker})` : ""} project with ${features.join("+") || "no features"}`;
  describe(label, { timeout: 300_000 }, async () => {
    const name = `e2e-${template === "basic" ? "" : `ms-${broker}-`}${pm}-${features.join("-") || "none"}`;
    const dir = path.join(tmp, name);
    const version = pm === "npm" ? undefined : latest(pm === "pnpm" ? "pnpm" : "@yarnpkg/cli-dist");
    await scaffold({
      targetDir: dir,
      projectName: name,
      template,
      broker,
      features,
      packageManager: { name: pm, version },
    });

    test("installs (then formats, as the CLI does)", () => {
      sh(pm, ["install"], dir);
      sh(pm, ["run", "format"], dir);
    });
    test("lints and is formatted", () => {
      sh(pm, ["run", "lint"], dir);
      sh(pm, ["run", "format:check"], dir);
    });
    if (features.includes("tests")) {
      test("its tests pass", () => {
        // sh() already fails on a non-zero exit. The summary is "# pass 16" (TAP, Node 22)
        // or "ℹ pass 16" (spec, Node 24), depending on Node's default reporter.
        // pnpm prefixes each workspace's lines ("services/auth test: # pass 6").
        const out = sh(pm, ["test"], dir);
        const summary = (kind) =>
          [...out.matchAll(new RegExp(`^(?:\\S+ test: )?(?:#|ℹ) ${kind} (\\d+)$`, "gm"))].map((m) => Number(m[1]));
        assert.ok(
          summary("pass").some((n) => n > 0),
          "no tests ran",
        );
        assert.ok(summary("fail").length > 0 && summary("fail").every((n) => n === 0), "some tests failed");
      });
    }
    if (start) {
      test("starts with its generated .env and serves requests", async () => {
        await startAndCheck(dir, name, { NODE_ENV: "production" });
      });
      test("starts with production dependencies only, like the Docker image", async () => {
        // .env says NODE_ENV=development, but dev tools such as pino-pretty aren't installed.
        await startAndCheck(dir, name, {}, () => sh("npm", ["prune", "--omit=dev"], dir));
      });
    }
  });
}

/**
 * Starts a generated project with `node --env-file=.env src/server.js` (settings in the
 * environment win over .env), then checks the health endpoint and a signup.
 * MongoDB comes from the project's own test dependency, started before `beforeStart`
 * (which may remove dev dependencies).
 */
async function startAndCheck(dir, name, overrides, beforeStart) {
  const { MongoMemoryServer } = createRequire(path.join(dir, "package.json"))("mongodb-memory-server");
  const mongo = await MongoMemoryServer.create();
  beforeStart?.();
  const server = spawn(process.execPath, ["--env-file=.env", "src/server.js"], {
    cwd: dir,
    env: { ...env, NODE_ENV: undefined, ...overrides, PORT: "3999", MONGO_URI: mongo.getUri(name) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  server.stdout.on("data", (d) => (output += d));
  server.stderr.on("data", (d) => (output += d));
  const exited = new Promise((r) => server.on("exit", r));
  try {
    const base = "http://localhost:3999/api/v1";
    let health;
    for (let i = 0; i < 40 && !health && server.exitCode === null; i++) {
      health = await fetch(`${base}/health`).catch(() => null);
      if (!health) await new Promise((r) => setTimeout(r, 250));
    }
    assert.ok(health, `the server didn't start:\n${output}`);
    assert.equal(health.status, 200);

    const signup = await fetch(`${base}/auth/signup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Ada", email: "ada@example.com", password: "a-long-password" }),
    });
    assert.equal(signup.status, 201, `signup failed:\n${output}`);
    assert.ok((await signup.json()).data.token);
  } finally {
    server.kill("SIGTERM");
    await exited;
    await mongo.stop();
  }
}
