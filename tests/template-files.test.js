import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { TEMPLATES_DIR } from "../src/scaffold.js";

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
