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

/** Installed while working on a template; never part of a generated project. */
const SKIP = new Set(["node_modules", "package-lock.json", "pnpm-lock.yaml", "yarn.lock"]);

async function* walk(dir, base = dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full, base);
    else yield path.relative(base, full).split(path.sep).join("/");
  }
}

/**
 * Whether a template path matches a pattern from template.json: an exact file, or a
 * folder ending in "/". "*" stands for one path segment: "services/*\/tests/".
 */
export function matchesPattern(file, pattern) {
  const folder = pattern.endsWith("/");
  const source = pattern
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join("[^/]+");
  return new RegExp(`^${source}${folder ? "" : "$"}`).test(file);
}

/**
 * The optional parts of a template: its features, and its message brokers as
 * "broker-<name>". Each can have files, dependencies and scripts that are removed when
 * it isn't chosen.
 */
function optionalParts(template) {
  return {
    ...template.features,
    ...Object.fromEntries(Object.entries(template.brokers ?? {}).map(([name, def]) => [`broker-${name}`, def])),
  };
}

/** Whether a template file belongs to an optional part that wasn't chosen. */
function isDisabledFile(file, parts, enabled) {
  return Object.entries(parts).some(
    ([part, def]) => !enabled.has(part) && (def.files ?? []).some((pattern) => matchesPattern(file, pattern)),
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
  broker,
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

  if (template.packageManagers && !template.packageManagers.includes(packageManager.name)) {
    throw new Error(`The ${templateName} template supports ${template.packageManagers.join(", ")} for now.`);
  }
  const brokers = Object.keys(template.brokers ?? {});
  const chosenBroker = broker ?? brokers[0];
  if (broker && !brokers.includes(broker)) {
    throw new Error(
      `Unknown broker "${broker}"${brokers.length ? `. Available: ${brokers.join(", ")}` : " (this template has none)"}.`,
    );
  }

  const parts = optionalParts(template);
  // The chosen features and broker. Marker blocks for them are kept, like those for the
  // package manager ("@feature pm-<name>").
  const enabled = new Set([...chosen, ...(chosenBroker ? [`broker-${chosenBroker}`] : [])]);
  const markerSet = new Set([...enabled, `pm-${packageManager.name}`]);

  if (existsSync(targetDir) && (await readdir(targetDir)).length > 0) {
    throw new Error(`${targetDir} already exists and isn't empty.`);
  }
  await mkdir(targetDir, { recursive: true });

  const written = [];
  for await (const file of walk(template.dir)) {
    if ((template.exclude ?? []).includes(file) || isDisabledFile(file, parts, enabled)) continue;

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

  // Workspace package names (npm workspaces), so dependencies between them can be rewritten.
  const packageFiles = written.filter((f) => path.basename(f) === "package.json");
  const workspaceNames = new Set();
  for (const file of packageFiles.filter((f) => f !== "package.json")) {
    workspaceNames.add(JSON.parse(await readFile(path.join(targetDir, file), "utf8")).name);
  }
  const rootPackage = JSON.parse(await readFile(path.join(targetDir, "package.json"), "utf8"));
  const workspaces = rootPackage.workspaces ?? [];

  for (const file of packageFiles) {
    await writePackageJson(path.join(targetDir, file), {
      root: file === "package.json" ? { projectName, broker: chosenBroker && template.brokers[chosenBroker] } : null,
      template,
      parts,
      enabled,
      packageManager,
      workspaceNames,
    });
  }
  await writeEnvFile(targetDir, template, parts, enabled);
  written.push(".env");

  if (packageManager.name === "pnpm") {
    // pnpm reads workspaces from pnpm-workspace.yaml, not package.json. It also stops
    // installs when a dependency wants to run an install script nobody approved, so each
    // part records its decision (e.g. mongodb-memory-server downloads MongoDB on first use).
    const allowBuilds = Object.assign(
      {},
      ...Object.entries(parts)
        .filter(([part]) => enabled.has(part))
        .map(([, def]) => def.pnpmAllowBuilds ?? {}),
    );
    const sections = [];
    if (workspaces.length) sections.push(`packages:\n${workspaces.map((w) => `  - "${w}"`).join("\n")}`);
    if (Object.keys(allowBuilds).length) {
      sections.push(
        `allowBuilds:\n${Object.entries(allowBuilds)
          .map(([pkg, allowed]) => `  ${pkg}: ${allowed}`)
          .join("\n")}`,
      );
    }
    if (sections.length) {
      await writeFile(path.join(targetDir, "pnpm-workspace.yaml"), `${sections.join("\n\n")}\n`);
      written.push("pnpm-workspace.yaml");
    }
  }

  if (packageManager.name === "yarn") {
    // Plain node_modules instead of Plug'n'Play, so `node src/server.js` and the tools just work.
    await writeFile(path.join(targetDir, ".yarnrc.yml"), "nodeLinker: node-modules\n");
    written.push(".yarnrc.yml");
  }

  return {
    files: written.sort(),
    features: [...chosen].sort(),
    packageManager: packageManager.name,
    ...(chosenBroker && { broker: chosenBroker }),
  };
}

/**
 * Cleans up one package.json:
 * - removes the dependencies and scripts of optional parts that weren't chosen;
 * - for pnpm and yarn, links workspaces with "workspace:*" (npm finds them by version);
 * - for the project's root package.json, also sets the name, pins pnpm/yarn, and applies
 *   script overrides for the chosen broker and package manager.
 */
async function writePackageJson(file, { root, template, parts, enabled, packageManager, workspaceNames }) {
  const pkg = JSON.parse(await readFile(file, "utf8"));

  for (const [part, def] of Object.entries(parts)) {
    if (enabled.has(part)) continue;
    for (const dep of def.dependencies ?? []) delete pkg.dependencies?.[dep];
    for (const dep of def.devDependencies ?? []) delete pkg.devDependencies?.[dep];
    for (const script of def.scripts ?? []) delete pkg.scripts?.[script];
  }

  if (packageManager.name !== "npm") {
    for (const field of ["dependencies", "devDependencies"]) {
      for (const dep of Object.keys(pkg[field] ?? {})) {
        if (workspaceNames.has(dep)) pkg[field][dep] = "workspace:*";
      }
    }
  }

  if (root) {
    pkg.name = root.projectName;
    pkg.version = "0.1.0";
    // Pins pnpm/yarn for Corepack, CI (pnpm/action-setup) and the Dockerfile.
    if (packageManager.name !== "npm" && packageManager.version) {
      pkg.packageManager = `${packageManager.name}@${packageManager.version}`;
    }
    if (packageManager.name === "pnpm") delete pkg.workspaces; // pnpm-workspace.yaml lists them
    const overrides = { ...root.broker?.rootScripts, ...template.packageManagerScripts?.[packageManager.name] };
    for (const [script, command] of Object.entries(overrides)) {
      // Only scripts the project has (e.g. "test" is gone without the tests feature).
      if (pkg.scripts?.[script] !== undefined) {
        pkg.scripts[script] = command.replaceAll(template.placeholder, root.projectName);
      }
    }
    if (root.broker?.minNode) pkg.engines = { ...pkg.engines, node: `>=${root.broker.minNode}` };
  }
  await writeFile(file, `${JSON.stringify(pkg, null, 2)}\n`);
}

/** .env from .env.example, with secrets filled with random values. */
async function writeEnvFile(targetDir, template, parts, enabled) {
  const example = path.join(targetDir, ".env.example");
  if (!existsSync(example)) return;
  let env = await readFile(example, "utf8");
  // Secrets the template always needs, plus those of the chosen parts.
  const secrets = [
    template.secrets ?? {},
    ...Object.entries(parts)
      .filter(([part]) => enabled.has(part))
      .map(([, def]) => def.secrets ?? {}),
  ];
  for (const [key, bytes] of secrets.flatMap(Object.entries)) {
    env = env.replace(new RegExp(`^${key}=.*$`, "m"), `${key}=${randomBytes(bytes).toString("base64url")}`);
  }
  await writeFile(path.join(targetDir, ".env"), env);
}
