import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import * as clack from "@clack/prompts";
import pc from "picocolors";
import { commands, detectPackageManager, PACKAGE_MANAGERS } from "./package-manager.js";
import { loadTemplate, scaffold, toProjectName, validateProjectName } from "./scaffold.js";

const HELP = `
Usage: npm create servekit@latest [project-name] [-- options]

Options:
  -t, --template <name>          basic or microservices
  -f, --features <list>          comma-separated: auth,docker,tests  (or "none")
  -p, --package-manager <name>   npm, pnpm or yarn (default: the one you ran this with)
  -b, --broker <name>            microservices: rabbitmq or kafka
  -y, --yes                      use the defaults for anything not given, without asking
      --no-install               don't install dependencies
      --no-git                   don't create a git repository
  -h, --help                     show this help
  -v, --version                  show the version

Examples:
  npm create servekit@latest
  pnpm create servekit my-api
  npm create servekit@latest my-api -- --yes
  npm create servekit@latest my-api -- --features auth,tests --no-install
`;

export const TEMPLATE_CHOICES = [
  { value: "basic", label: "Basic (monolith)", hint: "Express 5 + MongoDB, one deployable app" },
  {
    value: "microservices",
    label: "Microservices",
    hint: "API gateway, auth and an example service, RabbitMQ or Kafka events",
  },
];

export const BROKER_CHOICES = [
  { value: "rabbitmq", label: "RabbitMQ", hint: "queues per service, retries and dead-letter queues" },
  { value: "kafka", label: "Kafka", hint: "event log with consumer groups and dead-letter topics" },
];

function parse(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    allowNegative: true,
    options: {
      template: { type: "string", short: "t" },
      features: { type: "string", short: "f" },
      "package-manager": { type: "string", short: "p" },
      broker: { type: "string", short: "b" },
      yes: { type: "boolean", short: "y" },
      install: { type: "boolean" },
      git: { type: "boolean" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  });
  return { ...values, packageManager: values["package-manager"], dir: positionals[0] };
}

/** True if version a is older than b ("22.12.0" vs "22.15"). */
export function isOlder(a, b) {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  for (let i = 0; i < 3; i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
  }
  return false;
}

/**
 * The warning to show when this Node.js is older than the project needs, or undefined.
 * The project needs the higher of the template's and the chosen broker's minimum.
 */
export function nodeVersionWarning(current, templateMin, broker) {
  const brokerMin = broker?.minNode && isOlder(templateMin, broker.minNode) ? broker.minNode : undefined;
  const needed = brokerMin ?? templateMin;
  if (!isOlder(current, needed)) return undefined;
  const who = brokerMin ? `With ${broker.label}, the project` : "The generated project";
  return `${who} needs Node.js ${needed} or newer; you have ${current}.`;
}

/** Runs a command and collects its output. Never throws. */
export function run(command, args, cwd, env) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, shell: process.platform === "win32" });
    let output = "";
    child.stdout?.on("data", (d) => (output += d));
    child.stderr?.on("data", (d) => (output += d));
    child.on("error", (error) => resolve({ ok: false, output: error.message }));
    child.on("close", (code) => resolve({ ok: code === 0, output }));
  });
}

/** The package manager to use: --package-manager, or the one that ran the CLI. */
async function resolvePackageManager(flag, prompts) {
  if (!flag) {
    const detected = detectPackageManager();
    if (detected.note) prompts.log.warn(detected.note);
    return detected;
  }
  if (!PACKAGE_MANAGERS.includes(flag)) {
    throw new Error(`Unsupported package manager "${flag}". Use one of: ${PACKAGE_MANAGERS.join(", ")}`);
  }
  if (flag === "npm") return { name: "npm" };
  // pnpm and yarn get pinned in package.json, so find out which version is installed.
  const { ok, output } = await run(flag, ["--version"]);
  const version = output.trim().split("\n").pop();
  if (!ok || !/^\d+\.\d+\.\d+/.test(version)) {
    throw new Error(
      `${flag} isn't installed. Install it with: corepack install -g ${flag === "yarn" ? "yarn@stable" : "pnpm@latest"} (or use --package-manager npm).`,
    );
  }
  if (flag === "yarn" && version.startsWith("1.")) {
    throw new Error(
      "Yarn 1 isn't supported. Switch to Yarn 4 with: corepack install -g yarn@stable (or use --package-manager npm).",
    );
  }
  return { name: flag, version };
}

/**
 * The CLI. `deps` lets tests answer the questions without a terminal:
 *   prompts      a @clack/prompts-compatible object
 *   interactive  force asking (true) or not asking (false) the questions
 *   cwd          where relative project paths start
 */
export async function main(argv, deps = {}) {
  const p = deps.prompts ?? clack;
  const cwd = deps.cwd ?? process.cwd();
  const args = parse(argv);
  if (args.help) return void console.log(HELP);
  if (args.version) {
    const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
    return void console.log(pkg.version);
  }

  const interactive = deps.interactive ?? (!args.yes && process.stdin.isTTY && process.stdout.isTTY);
  /** Stops cleanly when the user presses Ctrl+C in a question. */
  const ensure = (value) => {
    if (p.isCancel(value)) {
      p.cancel("Cancelled. Nothing was created.");
      throw Object.assign(new Error("Cancelled"), { cancelled: true });
    }
    return value;
  };

  p.intro(pc.bgCyan(pc.black(" create-servekit ")));

  // 1. Project name / folder
  let dir = args.dir;
  if (!dir && interactive) {
    dir = ensure(
      await p.text({
        message: "Project name",
        placeholder: "my-backend",
        defaultValue: "my-backend",
        validate: (value) => (value ? validateProjectName(toProjectName(value)) : undefined),
      }),
    );
  }
  dir ||= "my-backend";
  const targetDir = path.resolve(cwd, dir);
  const projectName = toProjectName(path.basename(targetDir));
  const nameProblem = validateProjectName(projectName);
  if (nameProblem) throw new Error(`Invalid project name "${projectName}": ${nameProblem}`);

  // 2. Template
  let templateName = args.template;
  if (!templateName && interactive) {
    templateName = ensure(
      await p.select({ message: "Project type", options: TEMPLATE_CHOICES, initialValue: "basic" }),
    );
  }
  templateName ||= "basic";
  const available = TEMPLATE_CHOICES.filter((t) => !t.disabled).map((t) => t.value);
  if (!available.includes(templateName)) {
    throw new Error(`Unknown or unavailable template "${templateName}". Available: ${available.join(", ")}`);
  }
  const template = await loadTemplate(templateName);
  const allFeatures = Object.entries(template.features);

  // 2b. Message broker (microservices)
  let broker;
  const brokers = Object.keys(template.brokers ?? {});
  if (brokers.length) {
    broker = args.broker;
    if (!broker && interactive) {
      const options = BROKER_CHOICES.filter((choice) => brokers.includes(choice.value));
      broker = ensure(await p.select({ message: "Message broker", options, initialValue: brokers[0] }));
    }
    broker ||= brokers[0];
    if (!brokers.includes(broker)) {
      throw new Error(`Unknown or unavailable broker "${broker}". Available: ${brokers.join(", ")}`);
    }
  } else if (args.broker) {
    throw new Error(`The ${templateName} template has no message broker; --broker is for microservices.`);
  }

  const nodeWarning = nodeVersionWarning(
    process.versions.node,
    template.minNode ?? "22.12",
    broker && template.brokers[broker],
  );
  if (nodeWarning) p.log.warn(nodeWarning);

  // 3. Features
  let features;
  if (args.features !== undefined) {
    features =
      args.features === "none"
        ? []
        : args.features
            .split(",")
            .map((f) => f.trim())
            .filter(Boolean);
  } else if (interactive) {
    features = ensure(
      await p.multiselect({
        message: "Features (space to toggle, enter to confirm)",
        options: allFeatures.map(([value, def]) => ({ value, label: def.label, hint: def.hint })),
        initialValues: allFeatures.filter(([, def]) => def.default).map(([value]) => value),
        required: false,
      }),
    );
  }

  // 4. Package manager, install and git
  let packageManager = await resolvePackageManager(args.packageManager, p);
  if (template.packageManagers && !template.packageManagers.includes(packageManager.name)) {
    p.log.warn(
      `The ${templateName} template supports ${template.packageManagers.join(", ")} for now, so the project uses npm.`,
    );
    packageManager = { name: "npm" };
  }
  const pm = commands(packageManager.name);
  let install = args.install;
  if (install === undefined) {
    install = interactive
      ? ensure(await p.confirm({ message: `Install dependencies with ${packageManager.name}?` }))
      : true;
  }
  let git = args.git;
  if (git === undefined) git = interactive ? ensure(await p.confirm({ message: "Create a git repository?" })) : true;

  // Generate
  const spinner = p.spinner();
  spinner.start(`Creating ${projectName}`);
  let result;
  try {
    result = await scaffold({ targetDir, projectName, template: templateName, features, packageManager, broker });
  } catch (error) {
    spinner.stop("Couldn't create the project", 1);
    throw error;
  }
  const shownDir = path.relative(cwd, targetDir) || ".";
  spinner.stop(`Created ${pc.cyan(shownDir)} with ${result.features.join(", ") || "no extra features"}`);

  if (install) {
    spinner.start(`Installing dependencies (${pm.install})`);
    // A new project has no lock file yet. Yarn refuses to create one when CI is set, unless told it may.
    const { ok, output } = await run(packageManager.name, ["install"], targetDir, {
      YARN_ENABLE_IMMUTABLE_INSTALLS: "false",
    });
    if (ok) {
      // Format with the project's own Prettier settings: line lengths depend on the
      // project's name, so the template's formatting can't always match exactly.
      const formatted = await run(packageManager.name, ["run", "format"], targetDir);
      spinner.stop("Dependencies installed");
      if (!formatted.ok) {
        p.log.warn(`Formatting the new project failed; run ${pm.run("format")} in it before committing.`);
        p.log.message(formatted.output.trim().split("\n").slice(-10).join("\n"));
      }
    } else {
      spinner.stop(`${pm.install} failed; run it yourself in the project folder`, 1);
      p.log.message(output.trim().split("\n").slice(-15).join("\n"));
      install = false;
    }
  }

  if (git) {
    const init = await run("git", ["init", "-q"], targetDir);
    if (!init.ok) p.log.warn("git isn't available, so no repository was created.");
    else {
      await run("git", ["add", "-A"], targetDir);
      const commit = await run("git", ["commit", "-q", "-m", "Initial commit from create-servekit"], targetDir);
      p.log.success(
        commit.ok
          ? "Git repository created with an initial commit"
          : "Git repository created (commit the files yourself)",
      );
    }
  }

  const steps =
    templateName === "microservices"
      ? [
          `cd ${shownDir}`,
          "docker compose up --build   # run everything",
          "",
          "# or, to develop:",
          ...(install ? [] : [pm.install, pm.run("format")]),
          `${pm.run("infra")}            # MongoDB + ${template.brokers[broker].label}`,
          `${pm.run("dev")}              # all services, live reload`,
        ]
      : [
          `cd ${shownDir}`,
          ...(install ? [] : [pm.install, pm.run("format")]),
          "# check MONGO_URI in .env (it points to a local MongoDB)",
          ...(result.features.includes("auth") ? ["# JWT_SECRET in .env was generated for you"] : []),
          pm.run("dev"),
        ];
  p.note(steps.join("\n"), "Next steps");
  p.outro(`Done. The API will run at ${pc.cyan("http://localhost:3000/api/v1/health")}`);
  return result;
}
