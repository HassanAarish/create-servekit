import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, writeFile, copyFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { applyMarkers } from "./markers.js";
import { PACKAGE_MANAGERS, rewriteCommands } from "./package-manager.js";

export const TEMPLATES_DIR = path.join(import.meta.dirname, "..", "templates");

/** Files npm won't publish under their real names, stored with a "_" instead of the dot. */
const RENAMES = { _gitignore: ".gitignore" };

export async function loadTemplate(name, templatesDir = TEMPLATES_DIR) {
  const dir = path.join(templatesDir, name);
  const manifest = JSON.parse(await readFile(path.join(dir, "template.json"), "utf8"));
  return { ...manifest, dir };
}

/** Project names become the package name, folder and database name, so keep them simple. */
export function validateProjectName(name) {
  if (!name) return "Enter a project name.";
  if (name.length > 64) return "Use 64 characters or fewer.";
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(name)) {
    return "Use lowercase letters, numbers, dashes and underscores, starting with a letter or number.";
  }
  return undefined;
}

/** "My Cool API!" → "my-cool-api" */
export const toProjectName = (input) =>
  input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "")
    .slice(0, 64);

async function* walk(dir, base = dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full, base);
    else yield path.relative(base, full).split(path.sep).join("/");
  }
}

/** Whether a template file belongs to a feature that is switched off. */
function isDisabledFile(file, template, enabled) {
  return Object.entries(template.features).some(
    ([feature, def]) =>
      !enabled.has(feature) &&
      (def.files ?? []).some((pattern) => (pattern.endsWith("/") ? file.startsWith(pattern) : file === pattern)),
  );
}

/**
 * Creates a project from a template.
 *
 * @param {object} options
 * @param {string} options.targetDir     folder to create (must not exist, or be empty)
 * @param {string} options.projectName   package, folder and database name
 * @param {string} [options.template]    template folder name, e.g. "basic"
 * @param {string[]} [options.features]  enabled features; defaults to the template's defaults
 * @param {{ name: string, version?: string }} [options.packageManager]  npm (default), pnpm or yarn
 * @returns {Promise<{ files: string[], features: string[], packageManager: string }>}
 */
export async function scaffold({
  targetDir,
  projectName,
  template: templateName = "basic",
  features,
  packageManager = { name: "npm" },
  templatesDir,
}) {
  if (!PACKAGE_MANAGERS.includes(packageManager.name)) {
    throw new Error(`Unsupported package manager "${packageManager.name}". Use one of: ${PACKAGE_MANAGERS.join(", ")}`);
  }
  if (packageManager.name !== "npm" && !packageManager.version) {
    throw new Error(
      `A ${packageManager.name} version is needed to pin it in package.json (e.g. { name: "${packageManager.name}", version: "10.4.1" }).`,
    );
  }
  const problem = validateProjectName(projectName);
  if (problem) throw new Error(`Invalid project name "${projectName}": ${problem}`);

  const template = await loadTemplate(templateName, templatesDir);
  const known = Object.keys(template.features);
  const chosen = features ?? known.filter((f) => template.features[f].default);
  const unknown = chosen.filter((f) => !known.includes(f));
  if (unknown.length) throw new Error(`Unknown feature(s): ${unknown.join(", ")}. Available: ${known.join(", ")}`);
  const enabled = new Set(chosen);
  // Package-manager-specific blocks (Dockerfile, CI) are marked "@feature pm-<name>".
  const markerSet = new Set([...enabled, `pm-${packageManager.name}`]);

  if (existsSync(targetDir) && (await readdir(targetDir)).length > 0) {
    throw new Error(`${targetDir} already exists and isn't empty.`);
  }
  await mkdir(targetDir, { recursive: true });

  const written = [];
  for await (const file of walk(template.dir)) {
    if ((template.exclude ?? []).includes(file) || isDisabledFile(file, template, enabled)) continue;

    const name = path.basename(file);
    const outFile = path
      .join(path.dirname(file), RENAMES[name] ?? name)
      .split(path.sep)
      .join("/");
    const source = path.join(template.dir, file);
    const target = path.join(targetDir, outFile);
    await mkdir(path.dirname(target), { recursive: true });

    const buffer = await readFile(source);
    if (buffer.includes(0)) {
      await copyFile(source, target); // binary: copy as is
    } else {
      const text = rewriteCommands(
        applyMarkers(buffer.toString("utf8"), markerSet, file).replaceAll(template.placeholder, projectName),
        packageManager.name,
      );
      await writeFile(target, text);
    }
    written.push(outFile);
  }

  await writePackageJson(targetDir, projectName, template, enabled, packageManager);
  await writeEnvFile(targetDir, template, enabled);
  written.push(".env");

  if (packageManager.name === "pnpm") {
    // pnpm stops installs when a dependency wants to run an install script nobody approved.
    // Each feature records its decision (e.g. mongodb-memory-server downloads MongoDB on first use instead).
    const allowBuilds = Object.assign(
      {},
      ...Object.entries(template.features)
        .filter(([feature]) => enabled.has(feature))
        .map(([, def]) => def.pnpmAllowBuilds ?? {}),
    );
    if (Object.keys(allowBuilds).length) {
      const lines = Object.entries(allowBuilds).map(([pkg, allowed]) => `  ${pkg}: ${allowed}`);
      await writeFile(path.join(targetDir, "pnpm-workspace.yaml"), `allowBuilds:\n${lines.join("\n")}\n`);
      written.push("pnpm-workspace.yaml");
    }
  }

  if (packageManager.name === "yarn") {
    // Plain node_modules instead of Plug'n'Play, so `node src/server.js` and the tools just work.
    await writeFile(path.join(targetDir, ".yarnrc.yml"), "nodeLinker: node-modules\n");
    written.push(".yarnrc.yml");
  }

  return { files: written.sort(), features: [...enabled].sort(), packageManager: packageManager.name };
}

async function writePackageJson(targetDir, projectName, template, enabled, packageManager) {
  const file = path.join(targetDir, "package.json");
  const pkg = JSON.parse(await readFile(file, "utf8"));
  pkg.name = projectName;
  pkg.version = "0.1.0";
  // Pins pnpm/yarn for Corepack, CI (pnpm/action-setup) and the Dockerfile.
  if (packageManager.name !== "npm" && packageManager.version) {
    pkg.packageManager = `${packageManager.name}@${packageManager.version}`;
  }

  for (const [feature, def] of Object.entries(template.features)) {
    if (enabled.has(feature)) continue;
    for (const dep of def.dependencies ?? []) delete pkg.dependencies?.[dep];
    for (const dep of def.devDependencies ?? []) delete pkg.devDependencies?.[dep];
    for (const script of def.scripts ?? []) delete pkg.scripts?.[script];
  }
  await writeFile(file, `${JSON.stringify(pkg, null, 2)}\n`);
}

/** .env from .env.example, with each enabled feature's secrets filled with random values. */
async function writeEnvFile(targetDir, template, enabled) {
  const example = path.join(targetDir, ".env.example");
  if (!existsSync(example)) return;
  let env = await readFile(example, "utf8");
  for (const [feature, def] of Object.entries(template.features)) {
    if (!enabled.has(feature)) continue;
    for (const [key, bytes] of Object.entries(def.secrets ?? {})) {
      env = env.replace(new RegExp(`^${key}=.*$`, "m"), `${key}=${randomBytes(bytes).toString("base64url")}`);
    }
  }
  await writeFile(path.join(targetDir, ".env"), env);
}
