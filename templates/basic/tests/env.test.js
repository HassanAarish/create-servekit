import "./setup-env.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadEnv } from "../src/config/env.js";

test("invalid settings are all reported at once", () => {
  assert.throws(
    () => loadEnv({ PORT: "abc", JWT_SECRET: "short" }),
    (err) => {
      assert.match(err.message, /MONGO_URI is required/);
      // @feature auth
      assert.match(err.message, /JWT_SECRET must be at least 32/);
      // @end
      assert.match(err.message, /PORT/);
      return true;
    },
  );
});

test("defaults and CORS origins", () => {
  const env = loadEnv({
    MONGO_URI: "mongodb://x/y",
    // @feature auth
    JWT_SECRET: "x".repeat(32),
    // @end
    CORS_ORIGINS: "https://a.com, https://b.com",
  });
  assert.equal(env.PORT, 3000);
  assert.equal(env.isDevelopment, true);
  assert.deepEqual(env.CORS_ORIGINS, ["https://a.com", "https://b.com"]);
});
