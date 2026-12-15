import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { TEMPLATES_DIR } from "../src/scaffold.js";
import { detectPackageManager } from "../templates/microservices/scripts/package-manager.js";

/** Every template file, skipping anything installed while working on a template. */
async function templateFiles(dir = TEMPLATES_DIR) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await templateFiles(full)));
    else files.push(full);
  }
  return files;
}

test("template YAML files are valid as they are (editors and linters read the raw files)", async () => {
  const yamlFiles = (await templateFiles()).filter((f) => /\.ya?ml$/.test(f));
  assert.ok(yamlFiles.length > 0);
  for (const file of yamlFiles) {
    const text = await readFile(file, "utf8");
    // The yaml library rejects duplicate keys, such as two "cache:" lines.
    assert.doesNotThrow(() => parseYaml(text), `${path.relative(TEMPLATES_DIR, file)} isn't valid YAML`);
  }
});

test("template JSON files are valid", async () => {
  for (const file of (await templateFiles()).filter((f) => f.endsWith(".json"))) {
    const text = await readFile(file, "utf8");
    assert.doesNotThrow(() => JSON.parse(text), `${path.relative(TEMPLATES_DIR, file)} isn't valid JSON`);
  }
});

test("microservices dev script: the package manager comes from the user agent, packageManager or the lock file", () => {
  const ua = (pm) => `${pm} npm/? node/v22.22.0 linux x64`;
  // The one that ran the script wins.
  assert.equal(detectPackageManager({ userAgent: ua("pnpm/10.4.1"), files: ["yarn.lock"] }), "pnpm");
  assert.equal(detectPackageManager({ userAgent: ua("yarn/4.6.0"), packageManagerField: "pnpm@10.4.1" }), "yarn");
  assert.equal(detectPackageManager({ userAgent: "npm/10.9.2 node/v22.22.0", files: ["pnpm-lock.yaml"] }), "npm");
  // Started with plain `node scripts/dev.js`: package.json's packageManager, then the lock file.
  assert.equal(detectPackageManager({ packageManagerField: "yarn@4.6.0", files: ["package.json"] }), "yarn");
  assert.equal(detectPackageManager({ files: ["package.json", "pnpm-lock.yaml"] }), "pnpm");
  assert.equal(detectPackageManager({ files: ["package.json", "yarn.lock"] }), "yarn");
  assert.equal(detectPackageManager({ files: ["package.json", "package-lock.json"] }), "npm");
  assert.equal(detectPackageManager({ userAgent: "bun/1.2.0", files: ["package.json"] }), "npm");
  assert.equal(detectPackageManager(), "npm");
});
