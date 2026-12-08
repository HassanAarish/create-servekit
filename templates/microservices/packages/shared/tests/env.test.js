import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { csv, loadEnv, required } from "../src/index.js";

const shape = { PORT: z.coerce.number().default(3000), DB_URI: required("DB_URI is required"), ORIGINS: csv };

test("lists every problem at once", () => {
  assert.throws(
    () => loadEnv(shape, { PORT: "abc", NODE_ENV: "nope" }),
    (err) => /DB_URI is required/.test(err.message) && /PORT/.test(err.message) && /NODE_ENV/.test(err.message),
  );
});

test("empty values count as not set, so defaults apply", () => {
  const env = loadEnv(shape, { DB_URI: "mongodb://x/y", PORT: "", LOG_LEVEL: "", ORIGINS: "" });
  assert.equal(env.PORT, 3000);
  assert.equal(env.LOG_LEVEL, undefined);
  assert.deepEqual(env.ORIGINS, []);
  assert.equal(env.isDevelopment, true);
});

test("comma-separated lists", () => {
  assert.deepEqual(loadEnv(shape, { DB_URI: "x", ORIGINS: "https://a.com, https://b.com" }).ORIGINS, [
    "https://a.com",
    "https://b.com",
  ]);
});
