import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { main } from "../src/cli.js";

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
  // Microservices is shown but can't be picked yet.
  const types = prompts.asked.find((q) => q.kind === "select").options;
  assert.deepEqual(
    types.map((o) => [o.value, Boolean(o.disabled)]),
    [
      ["basic", false],
      ["microservices", true],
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
  await assert.rejects(
    main(["x1", "--yes", "-t", "microservices"], { prompts, cwd: tmp }),
    /unavailable template "microservices"/,
  );
  await assert.rejects(main(["x2", "--yes", "-p", "bun"], { prompts, cwd: tmp }), /Unsupported package manager "bun"/);
  assert.ok(!existsSync(path.join(tmp, "x1")) && !existsSync(path.join(tmp, "x2")));
});
