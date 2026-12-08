import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import * as p from "@clack/prompts";
import pc from "picocolors";
import { loadTemplate, scaffold, toProjectName, validateProjectName } from "./scaffold.js";

const HELP = `
Usage: npm create servekit@latest [project-name] [-- options]

Options:
  -t, --template <name>    basic (more coming soon)
  -f, --features <list>    comma-separated: auth,docker,tests  (or "none")
  -y, --yes                use the defaults for anything not given, without asking
      --no-install         don't run npm install
      --no-git             don't create a git repository
  -h, --help               show this help
  -v, --version            show the version

Examples:
  npm create servekit@latest
  npm create servekit@latest my-api -- --yes
  npm create servekit@latest my-api -- --features auth,tests --no-install
`;

const TEMPLATE_CHOICES = [
  { value: "basic", label: "Basic (monolith)", hint: "Express 5 + MongoDB, one deployable app" },
  { value: "microservices", label: "Microservices", hint: "coming soon", disabled: true },
];

function parse(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    allowNegative: true,
    options: {
      template: { type: "string", short: "t" },
      features: { type: "string", short: "f" },
      yes: { type: "boolean", short: "y" },
      install: { type: "boolean" },
      git: { type: "boolean" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  });
  return { ...values, dir: positionals[0] };
}

/** Stops cleanly when the user presses Ctrl+C in a prompt. */
function ensure(value) {
  if (p.isCancel(value)) {
    p.cancel("Cancelled. Nothing was created.");
    process.exit(0);
  }
  return value;
}

function run(command, args, cwd) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, shell: process.platform === "win32" });
    let output = "";
    child.stdout?.on("data", (d) => (output += d));
    child.stderr?.on("data", (d) => (output += d));
    child.on("error", (error) => resolve({ ok: false, output: error.message }));
    child.on("close", (code) => resolve({ ok: code === 0, output }));
  });
}

export async function main(argv) {
  const args = parse(argv);
  if (args.help) return void console.log(HELP);
  if (args.version) {
    const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
    return void console.log(pkg.version);
  }

  const interactive = !args.yes && process.stdin.isTTY && process.stdout.isTTY;
  p.intro(pc.bgCyan(pc.black(" create-servekit ")));

  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 12)) {
    p.log.warn(`The generated project needs Node.js 22.12 or newer; you have ${process.versions.node}.`);
  }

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
  const projectName = toProjectName(path.basename(path.resolve(dir)));
  const nameProblem = validateProjectName(projectName);
  if (nameProblem) throw new Error(`Invalid project name "${projectName}": ${nameProblem}`);
  const targetDir = path.resolve(dir);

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

  // 4. Install and git
  let install = args.install;
  if (install === undefined)
    install = interactive ? ensure(await p.confirm({ message: "Install dependencies with npm?" })) : true;
  let git = args.git;
  if (git === undefined) git = interactive ? ensure(await p.confirm({ message: "Create a git repository?" })) : true;

  // Generate
  const spinner = p.spinner();
  spinner.start(`Creating ${projectName}`);
  let result;
  try {
    result = await scaffold({ targetDir, projectName, template: templateName, features });
  } catch (error) {
    spinner.stop("Couldn't create the project", 1);
    throw error;
  }
  spinner.stop(
    `Created ${pc.cyan(path.relative(process.cwd(), targetDir) || ".")} with ${result.features.join(", ") || "no extra features"}`,
  );

  if (install) {
    spinner.start("Installing dependencies (npm install)");
    const { ok, output } = await run("npm", ["install", "--no-audit", "--no-fund"], targetDir);
    if (ok) spinner.stop("Dependencies installed");
    else {
      spinner.stop("npm install failed; run it yourself in the project folder", 1);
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

  const steps = [
    `cd ${path.relative(process.cwd(), targetDir) || "."}`,
    ...(install ? [] : ["npm install"]),
    "# check MONGO_URI in .env (it points to a local MongoDB)",
    ...(result.features.includes("auth") ? ["# JWT_SECRET in .env was generated for you"] : []),
    "npm run dev",
  ];
  p.note(steps.join("\n"), "Next steps");
  p.outro(`Done. The API will run at ${pc.cyan("http://localhost:3000/api/v1/health")}`);
}
