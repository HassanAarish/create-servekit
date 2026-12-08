import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { startTestApp } from "./helpers.js";

let t;
before(async () => {
  t = await startTestApp();
});
after(() => t.stop());

describe("app", () => {
  test("health check reports the database", async () => {
    const res = await t.api().get("/api/v1/health");
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.db, "connected");
  });

  test("every response has a request ID, and callers can pass their own", async () => {
    const res = await t.api().get("/api/v1/health").set("x-request-id", "trace-123");
    assert.equal(res.headers["x-request-id"], "trace-123");
    assert.match((await t.api().get("/api/v1/health")).headers["x-request-id"], /^[0-9a-f-]{36}$/);
  });

  test("security headers are set and x-powered-by is hidden", async () => {
    const res = await t.api().get("/api/v1/health");
    assert.equal(res.headers["x-content-type-options"], "nosniff");
    assert.equal(res.headers["x-powered-by"], undefined);
  });

  test("unknown routes get a 404 in the standard error shape", async () => {
    const res = await t.api().get("/api/v1/nope");
    assert.equal(res.status, 404);
    assert.deepEqual({ success: res.body.success, code: res.body.data.code }, { success: false, code: "NOT_FOUND" });
    assert.ok(res.body.requestId);
  });

  test("malformed JSON is a 400, not a 500", async () => {
    const res = await t.api().post("/api/v1/health").set("content-type", "application/json").send("{oops");
    assert.equal(res.status, 400);
    assert.equal(res.body.data.code, "INVALID_JSON");
  });
});
