import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm, writeFile, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadTemplate, scaffold, toProjectName, validateProjectName } from "../src/scaffold.js";

const tmp = await mkdtemp(path.join(os.tmpdir(), "servekit-"));
after(() => rm(tmp, { recursive: true, force: true }));

const template = await loadTemplate("basic");
const FEATURES = Object.keys(template.features);
/** Every subset of the features: 2^n combinations. */
const combos = Array.from({ length: 2 ** FEATURES.length }, (_, mask) => FEATURES.filter((_, i) => mask & (1 << i)));

async function allFiles(dir, base = dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await allFiles(full, base)));
    else out.push(path.relative(base, full));
  }
  return out;
}

for (const features of combos) {
  const label = features.join("+") || "no features";
  describe(`basic template with ${label}`, async () => {
    const name = `app-${features.join("-") || "none"}`;
    const dir = path.join(tmp, name);
    const result = await scaffold({ targetDir: dir, projectName: name, template: "basic", features });
    const files = await allFiles(dir);
    const read = (f) => readFile(path.join(dir, f), "utf8");
    const pkg = JSON.parse(await read("package.json"));

    test("no markers, placeholder or template-only files are left", async () => {
      for (const file of files) {
        const text = await read(file);
        assert.doesNotMatch(text, /@feature\s|@end\b/, `marker left in ${file}`);
        assert.doesNotMatch(text, /basic-backend/, `placeholder left in ${file}`);
      }
      assert.ok(!files.includes("template.json"));
      assert.ok(files.includes(".gitignore") && !files.includes("_gitignore"));
      assert.deepEqual(result.features, [...features].sort());
    });

    test("files, dependencies and scripts match the features", () => {
      const has = (f) => files.includes(f);
      assert.equal(has("src/routes/auth.routes.js"), features.includes("auth"));
      assert.equal(has("Dockerfile"), features.includes("docker"));
      assert.equal(has("tests/helpers.js"), features.includes("tests"));
      assert.equal(has("tests/auth.test.js"), features.includes("auth") && features.includes("tests"));
      assert.equal("jsonwebtoken" in pkg.dependencies, features.includes("auth"));
      assert.equal("supertest" in (pkg.devDependencies ?? {}), features.includes("tests"));
      assert.equal("test" in pkg.scripts, features.includes("tests"));
      assert.equal(pkg.name, name);
    });

    test(".env has a random JWT secret only with auth, and the project's database name", async () => {
      const env = await read(".env");
      assert.match(env, new RegExp(`MONGO_URI=mongodb://localhost:27017/${name}\\n`));
      if (features.includes("auth")) assert.match(env, /^JWT_SECRET=[\w-]{64}$/m);
      else assert.doesNotMatch(env, /JWT_SECRET/);
    });

    test("every relative import points to a file that exists", async () => {
      for (const file of files.filter((f) => f.endsWith(".js"))) {
        const text = await read(file);
        for (const [, spec] of text.matchAll(/(?:import|from)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g)) {
          assert.ok(existsSync(path.join(dir, path.dirname(file), spec)), `${file} imports missing ${spec}`);
        }
      }
    });

    test("every JavaScript file parses", () => {
      for (const file of files.filter((f) => f.endsWith(".js"))) {
        execFileSync(process.execPath, ["--check", path.join(dir, file)]);
      }
    });
  });
}

test("refuses a folder that isn't empty, and unknown features", async () => {
  const dir = path.join(tmp, "taken");
  await mkdir(dir);
  await writeFile(path.join(dir, "keep.txt"), "mine");
  await assert.rejects(scaffold({ targetDir: dir, projectName: "taken" }), /already exists and isn't empty/);
  assert.equal(await readFile(path.join(dir, "keep.txt"), "utf8"), "mine");
  await assert.rejects(
    scaffold({ targetDir: path.join(tmp, "x"), projectName: "x", features: ["payments"] }),
    /Unknown feature\(s\): payments/,
  );
});

test("project names", () => {
  assert.equal(toProjectName("My Cool API!"), "my-cool-api");
  assert.equal(validateProjectName("my-api"), undefined);
  assert.match(validateProjectName("My API"), /lowercase/);
  assert.match(validateProjectName(""), /Enter a project name/);
});

test("the CLI works without prompts", async () => {
  const dir = path.join(tmp, "from-cli");
  const out = execFileSync(
    process.execPath,
    [
      path.join(import.meta.dirname, "../bin/create-servekit.js"),
      dir,
      "--yes",
      "--no-install",
      "--no-git",
      "--features",
      "auth,tests",
    ],
    { encoding: "utf8" },
  );
  assert.match(out, /Created/);
  assert.ok(existsSync(path.join(dir, "src/routes/auth.routes.js")));
  assert.ok(!existsSync(path.join(dir, "Dockerfile")));
  assert.ok(!existsSync(path.join(dir, ".git")));
});
