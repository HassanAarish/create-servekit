import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm, writeFile, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parse as parseYaml } from "yaml";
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

for (const features of [["tests"], []]) {
  describe(`microservices template with ${features.join("+") || "no features"}`, async () => {
    const name = `platform-${features.join("-") || "none"}`;
    const dir = path.join(tmp, name);
    const result = await scaffold({ targetDir: dir, projectName: name, template: "microservices", features });
    const files = await allFiles(dir);
    const read = (f) => readFile(path.join(dir, f), "utf8");
    const withTests = features.includes("tests");

    test("has every service, and nothing from developing the template", () => {
      for (const f of [
        "services/gateway/src/app.js",
        "services/auth/src/app.js",
        "services/notes/src/app.js",
        "packages/shared/src/broker.js",
        "docker-compose.yml",
        "Dockerfile",
        ".gitignore",
      ]) {
        assert.ok(files.includes(f), `missing ${f}`);
      }
      assert.ok(!files.some((f) => f.includes("node_modules") || f.endsWith("package-lock.json")));
      assert.ok(!files.includes("template.json"));
      assert.equal(files.includes("services/notes/tests/notes.test.js"), withTests);
      assert.equal(files.includes("packages/shared/tests/broker.test.js"), withTests);
      assert.equal(result.packageManager, "npm");
    });

    test("workspaces are renamed and depend on each other by the new name", async () => {
      const root = JSON.parse(await read("package.json"));
      assert.equal(root.name, name);
      assert.equal("test" in root.scripts, withTests);
      assert.equal("supertest" in root.devDependencies, withTests);
      const shared = JSON.parse(await read("packages/shared/package.json"));
      assert.equal(shared.name, `@${name}/shared`);
      for (const service of ["gateway", "auth", "notes"]) {
        const pkg = JSON.parse(await read(`services/${service}/package.json`));
        assert.equal(pkg.name, `@${name}/${service}`);
        assert.ok(`@${name}/shared` in pkg.dependencies, `${service} depends on the shared package`);
        assert.equal("test" in pkg.scripts, withTests, `${service} test script`);
        assert.doesNotMatch(await read(`services/${service}/src/app.js`), /microservices-backend/);
      }
    });

    test("no markers or placeholder left, and .env has a JWT secret", async () => {
      for (const file of files) {
        const text = await read(file);
        assert.doesNotMatch(text, /@feature\s|@end\b/, `marker left in ${file}`);
        assert.doesNotMatch(text, /microservices-backend/, `placeholder left in ${file}`);
      }
      assert.match(await read(".env"), /^JWT_SECRET=[\w-]{64}$/m);
      assert.match(await read(".env"), new RegExp(`AUTH_MONGO_URI=mongodb://localhost:27017/${name}-auth`));
    });

    test("imports resolve and every JavaScript file parses", async () => {
      for (const file of files.filter((f) => f.endsWith(".js"))) {
        const text = await read(file);
        for (const [, spec] of text.matchAll(/(?:import|from)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g)) {
          assert.ok(existsSync(path.join(dir, path.dirname(file), spec)), `${file} imports missing ${spec}`);
        }
        for (const [, pkgName] of text.matchAll(/from\s+["'](@[^/"']+\/[^/"']+)["']/g)) {
          if (pkgName.startsWith(`@${name}/`)) {
            assert.ok(
              existsSync(path.join(dir, "packages", pkgName.split("/")[1])),
              `${file} imports unknown workspace ${pkgName}`,
            );
          }
        }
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

describe("package managers", async () => {
  const PMS = [{ name: "npm" }, { name: "pnpm", version: "10.4.1" }, { name: "yarn", version: "4.6.0" }];
  for (const packageManager of PMS) {
    const pm = packageManager.name;
    const dir = path.join(tmp, `pm-${pm}`);
    await scaffold({ targetDir: dir, projectName: `pm-${pm}`, packageManager });
    const read = (f) => readFile(path.join(dir, f), "utf8");

    test(`${pm}: package.json, Dockerfile and CI use ${pm}`, async () => {
      const pkg = JSON.parse(await read("package.json"));
      assert.equal(pkg.packageManager, pm === "npm" ? undefined : `${pm}@${packageManager.version}`);

      const lockFile = { npm: "package-lock.json", pnpm: "pnpm-lock.yaml", yarn: "yarn.lock" }[pm];
      const dockerfile = await read("Dockerfile");
      assert.match(dockerfile, new RegExp(`COPY package.json ${lockFile.replace(".", "\\.")}`));
      for (const other of ["package-lock.json", "pnpm-lock.yaml", "yarn.lock"].filter((f) => f !== lockFile)) {
        assert.ok(!dockerfile.includes(other), `${pm} Dockerfile mentions ${other}`);
      }

      const ci = parseYaml(await read(".github/workflows/ci.yml"));
      const steps = ci.jobs.check.steps;
      const runs = steps.filter((s) => s.run).map((s) => s.run);
      const install = {
        npm: "npm ci --no-audit --no-fund",
        pnpm: "pnpm install --frozen-lockfile",
        yarn: "yarn install --immutable",
      }[pm];
      assert.ok(runs.includes(install), `${pm} CI installs with "${install}"`);
      assert.ok(runs.includes(`${pm} test`) && runs.includes(`${pm} run lint`));
      assert.equal(steps.find((s) => s.uses?.startsWith("actions/setup-node")).with.cache, pm);
      assert.equal(
        steps.some((s) => s.uses?.startsWith("pnpm/action-setup")),
        pm === "pnpm",
      );
    });

    test(`${pm}: README commands and yarn settings`, async () => {
      const readme = await read("README.md");
      assert.match(readme, new RegExp(`${pm} run dev`));
      if (pm !== "npm") assert.doesNotMatch(readme, /\bnpm (run|test|install)\b/);
      assert.equal(existsSync(path.join(dir, ".yarnrc.yml")), pm === "yarn");
      // Recent pnpm refuses to install until mongodb-memory-server's install script is decided on.
      assert.equal(existsSync(path.join(dir, "pnpm-workspace.yaml")), pm === "pnpm");
      if (pm === "pnpm")
        assert.match(await read("pnpm-workspace.yaml"), /allowBuilds:\n {2}mongodb-memory-server: false/);
      assert.equal((await read(".gitignore")).includes(".pnp.*"), pm === "yarn");
    });
  }

  test("pnpm and yarn need a version to pin", async () => {
    await assert.rejects(
      scaffold({ targetDir: path.join(tmp, "nover"), projectName: "nover", packageManager: { name: "pnpm" } }),
      /pnpm version is needed/,
    );
  });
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
