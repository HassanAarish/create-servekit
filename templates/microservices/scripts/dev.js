/**
 * npm run dev: starts every service with --watch, each line labelled with its service.
 * Needs MongoDB and the message broker running (npm run infra starts them in Docker).
 * Ctrl+C stops everything.
 */
import { spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { detectPackageManager } from "./package-manager.js";

const SERVICES = readdirSync(new URL("../services", import.meta.url));
const COLORS = [36, 35, 33, 32, 34, 31]; // cyan, magenta, yellow, green, blue, red
const width = Math.max(...SERVICES.map((s) => s.length));
let stopping = false;

// Run each service's dev script with the package manager that ran this one, or, when it
// was started with plain `node scripts/dev.js`, the one the project uses.
const root = new URL("..", import.meta.url);
const pm = detectPackageManager({
  userAgent: process.env.npm_config_user_agent,
  packageManagerField: JSON.parse(readFileSync(new URL("package.json", root), "utf8")).packageManager,
  files: readdirSync(root),
});
function devCommand(service) {
  if (pm === "pnpm") return ["pnpm", ["--filter", `./services/${service}`, "run", "dev"]];
  if (pm === "yarn") {
    const { name } = JSON.parse(readFileSync(new URL(`../services/${service}/package.json`, import.meta.url), "utf8"));
    return ["yarn", ["workspace", name, "run", "dev"]];
  }
  return ["npm", ["run", "dev", "--workspace", `services/${service}`, "--silent"]];
}

const children = SERVICES.map((service, i) => {
  const label = `\x1b[${COLORS[i % COLORS.length]}m${service.padEnd(width)}\x1b[0m │ `;
  const [command, args] = devCommand(service);
  const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32" });
  for (const stream of [child.stdout, child.stderr]) {
    let buffered = "";
    stream.on("data", (chunk) => {
      const lines = (buffered + chunk).split("\n");
      buffered = lines.pop();
      for (const line of lines) process.stdout.write(label + line + "\n");
    });
  }
  child.on("exit", (code, signal) => {
    if (!stopping) process.stdout.write(`${label}exited (${signal ?? code})\n`);
  });
  return child;
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    stopping = true;
    for (const child of children) child.kill("SIGTERM");
    setTimeout(() => process.exit(0), 3_000).unref();
  });
}
