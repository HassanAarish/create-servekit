import { test } from "node:test";
import assert from "node:assert/strict";
import { commands, detectPackageManager, rewriteCommands } from "../src/package-manager.js";

test("detects the package manager that ran the CLI", () => {
  assert.deepEqual(detectPackageManager("npm/10.9.2 node/v22.12.0 linux x64 workspaces/false"), {
    name: "npm",
    version: "10.9.2",
  });
  assert.deepEqual(detectPackageManager("pnpm/10.4.1 npm/? node/v22.12.0 linux x64"), {
    name: "pnpm",
    version: "10.4.1",
  });
  assert.deepEqual(detectPackageManager("yarn/4.6.0 npm/? node/v22.12.0 linux x64"), {
    name: "yarn",
    version: "4.6.0",
  });
  assert.deepEqual(detectPackageManager(""), { name: "npm" });
});

test("falls back to npm, with a note, for Yarn 1 and unsupported tools", () => {
  const yarn1 = detectPackageManager("yarn/1.22.22 npm/? node/v22.12.0 linux x64");
  assert.equal(yarn1.name, "npm");
  assert.match(yarn1.note, /Yarn 1/);
  const bun = detectPackageManager("bun/1.2.0 npm/? node/v22.12.0 linux x64");
  assert.equal(bun.name, "npm");
  assert.match(bun.note, /bun isn't supported/);
});

test("commands and README text per package manager", () => {
  assert.equal(commands("pnpm").run("dev"), "pnpm run dev");
  assert.equal(commands("yarn").run("test"), "yarn test");
  assert.equal(
    rewriteCommands("npm install, then `npm run dev`; npm test; npm start; npm ci stays; on npm", "pnpm"),
    "pnpm install, then `pnpm run dev`; pnpm test; pnpm start; npm ci stays; on npm",
  );
  assert.equal(rewriteCommands("npm run dev", "npm"), "npm run dev");
  assert.equal(
    rewriteCommands("        with:\n          cache: npm\n", "yarn"),
    "        with:\n          cache: yarn\n",
  );
});
