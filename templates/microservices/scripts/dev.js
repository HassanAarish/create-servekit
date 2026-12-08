/**
 * npm run dev: starts every service with --watch, each line labelled with its service.
 * Needs MongoDB and RabbitMQ running (npm run infra starts both in Docker).
 * Ctrl+C stops everything.
 */
import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";

const SERVICES = readdirSync(new URL("../services", import.meta.url));
const COLORS = [36, 35, 33, 32, 34, 31]; // cyan, magenta, yellow, green, blue, red
const width = Math.max(...SERVICES.map((s) => s.length));
let stopping = false;

const children = SERVICES.map((service, i) => {
  const label = `\x1b[${COLORS[i % COLORS.length]}m${service.padEnd(width)}\x1b[0m │ `;
  const child = spawn("npm", ["run", "dev", "--workspace", `services/${service}`, "--silent"], {
    stdio: ["ignore", "pipe", "pipe"],
    shell: process.platform === "win32",
  });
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
