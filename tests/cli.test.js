import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { main, nodeVersionWarning } from "../src/cli.js";

const tmp = await mkdtemp(path.join(os.tmpdir(), "servekit-cli-"));
after(() => rm(tmp, { recursive: true, force: true }));

const CANCEL = Symbol("cancel");

/** A stand-in for @clack/prompts that answers each question from `answers` and records what was asked. */
function fakePrompts(answers) {
  const asked = [];
  const answer = (kind) => async (opts) => {
    asked.push({ kind, ...opts });
    return answers[kind];
  };
  const noop = () => {};
  return {
    asked,
    intro: noop,
    outro: noop,
    note: noop,
    cancel: noop,
    log: { warn: noop, success: noop, message: noop },
    spinner: () => ({ start: noop, stop: noop }),
    isCancel: (value) => value === CANCEL,
    text: answer("text"),
    select: answer("select"),
    multiselect: answer("multiselect"),
    confirm: answer("confirm"),
  };
}

test("asks every question and uses the answers", async () => {
  const prompts = fakePrompts({ text: "Shop API", select: "basic", multiselect: ["auth"], confirm: false });
  const result = await main([], { prompts, interactive: true, cwd: tmp });

  assert.deepEqual(
    prompts.asked.map((q) => q.kind),
    ["text", "select", "multiselect", "confirm", "confirm"],
  );
  const types = prompts.asked.find((q) => q.kind === "select").options;
  assert.deepEqual(
    types.map((o) => [o.value, Boolean(o.disabled)]),
    [
      ["basic", false],
      ["microservices", false],
    ],
  );
  // The features question starts with the template's defaults ticked.
  assert.deepEqual(prompts.asked.find((q) => q.kind === "multiselect").initialValues, ["auth", "docker", "tests"]);

  assert.deepEqual(result.features, ["auth"]);
  const dir = path.join(tmp, "Shop API");
  assert.equal(JSON.parse(await readFile(path.join(dir, "package.json"), "utf8")).name, "shop-api");
  assert.ok(existsSync(path.join(dir, "src/routes/auth.routes.js")));
  assert.ok(!existsSync(path.join(dir, "Dockerfile")));
  assert.ok(!existsSync(path.join(dir, "node_modules")), "install was declined");
  assert.ok(!existsSync(path.join(dir, ".git")), "git was declined");
});

test("flags skip the matching questions", async () => {
  const prompts = fakePrompts({ confirm: false });
  await main(["flagged", "--features", "tests", "--template", "basic"], { prompts, interactive: true, cwd: tmp });
  assert.deepEqual(
    prompts.asked.map((q) => q.kind),
    ["confirm", "confirm"],
  );
});

test("Ctrl+C in a question stops without creating anything", async () => {
  const prompts = fakePrompts({ text: "cancelled-app", select: CANCEL });
  await assert.rejects(main([], { prompts, interactive: true, cwd: tmp }), (err) => err.cancelled === true);
  assert.ok(!existsSync(path.join(tmp, "cancelled-app")));
});

test("clear errors for unavailable templates and package managers", async () => {
  const prompts = fakePrompts({});
  await assert.rejects(main(["x1", "--yes", "-t", "graphql"], { prompts, cwd: tmp }), /unavailable template "graphql"/);
  await assert.rejects(main(["x2", "--yes", "-p", "bun"], { prompts, cwd: tmp }), /Unsupported package manager "bun"/);
  assert.ok(!existsSync(path.join(tmp, "x1")) && !existsSync(path.join(tmp, "x2")));
});

test("microservices asks for the broker: RabbitMQ or Kafka", async () => {
  const prompts = fakePrompts({ text: "platform", multiselect: ["tests"], confirm: false });
  // select answers "Project type", then "Message broker"
  const selects = ["microservices", "rabbitmq"];
  prompts.select = async (opts) => {
    prompts.asked.push({ kind: "select", ...opts });
    return selects.shift();
  };
  const result = await main([], { prompts, interactive: true, cwd: tmp });
  const broker = prompts.asked.find((q) => q.message === "Message broker");
  assert.deepEqual(
    broker.options.map((o) => [o.value, Boolean(o.disabled)]),
    [
      ["rabbitmq", false],
      ["kafka", false],
    ],
  );
  assert.deepEqual(result.features, ["tests"]);
  assert.ok(existsSync(path.join(tmp, "platform/services/gateway/src/app.js")));
});

test("broker rules, and pnpm for microservices", async () => {
  const prompts = fakePrompts({});
  await assert.rejects(
    main(["k1", "--yes", "-t", "microservices", "-b", "zeromq"], { prompts, cwd: tmp }),
    /unavailable broker "zeromq"/,
  );
  await assert.rejects(
    main(["k2", "--yes", "-b", "kafka", "--no-install", "--no-git"], { prompts, cwd: tmp }),
    /no message broker/,
  );

  const kafka = await main(["k3", "--yes", "-t", "microservices", "-b", "kafka", "--no-install", "--no-git"], {
    prompts,
    cwd: tmp,
  });
  assert.equal(kafka.broker, "kafka");

  // pnpm (detected from how the CLI was run) is used for microservices too.
  const ua = process.env.npm_config_user_agent;
  process.env.npm_config_user_agent = "pnpm/10.4.1 npm/? node/v22.22.0 linux x64";
  try {
    const result = await main(["k4", "--yes", "-t", "microservices", "--no-install", "--no-git"], {
      prompts,
      cwd: tmp,
    });
    assert.equal(result.packageManager, "pnpm");
  } finally {
    if (ua === undefined) delete process.env.npm_config_user_agent;
    else process.env.npm_config_user_agent = ua;
  }
});

test("the Node.js warning names the higher of the template's and the broker's minimum", () => {
  const kafka = { label: "Kafka", minNode: "22.22" };
  const rabbitmq = { label: "RabbitMQ" };
  // Older than both: the broker's higher version, not only the template's.
  assert.equal(
    nodeVersionWarning("22.12.0", "22.15", kafka),
    "With Kafka, the project needs Node.js 22.22 or newer; you have 22.12.0.",
  );
  assert.equal(
    nodeVersionWarning("22.16.0", "22.15", kafka),
    "With Kafka, the project needs Node.js 22.22 or newer; you have 22.16.0.",
  );
  assert.equal(
    nodeVersionWarning("22.12.0", "22.15", rabbitmq),
    "The generated project needs Node.js 22.15 or newer; you have 22.12.0.",
  );
  assert.equal(
    nodeVersionWarning("22.12.0", "22.15", undefined),
    "The generated project needs Node.js 22.15 or newer; you have 22.12.0.",
  );
  assert.equal(nodeVersionWarning("22.22.0", "22.15", kafka), undefined);
  assert.equal(nodeVersionWarning("24.0.0", "22.15", rabbitmq), undefined);
});
