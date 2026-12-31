import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createUser, startTestApp } from "./helpers.js";
import { User } from "../src/models/user.model.js";

let t;
before(async () => {
  t = await startTestApp();
});
after(() => t.stop());
beforeEach(() => t.reset());

const bearer = (token) => ({ authorization: `Bearer ${token}` });

describe("signup", () => {
  test("creates an account, hashes the password and returns a token", async () => {
    const res = await t
      .api()
      .post("/api/v1/auth/signup")
      .send({ name: " Ada ", email: "Ada@Example.com", password: "a-long-password" });
    assert.equal(res.status, 201);
    assert.equal(res.body.data.user.email, "ada@example.com");
    assert.equal(res.body.data.user.name, "Ada");
    assert.equal(res.body.data.user.password, undefined);
    assert.ok(res.body.data.user.id);
    assert.ok(res.body.data.token);

    const stored = await User.findOne({ email: "ada@example.com" }).select("+password");
    assert.notEqual(stored.password, "a-long-password");
    assert.equal(await stored.checkPassword("a-long-password"), true);
  });

  test("an email can only be used once, whatever its case", async () => {
    await createUser({ email: "taken@example.com" });
    const res = await t
      .api()
      .post("/api/v1/auth/signup")
      .send({ name: "X", email: "TAKEN@example.com", password: "a-long-password" });
    assert.equal(res.status, 409);
    assert.equal(res.body.data.code, "EMAIL_TAKEN");
  });

  test("invalid input is a 422 with a message per field", async () => {
    const res = await t.api().post("/api/v1/auth/signup").send({ email: "nope", password: "short" });
    assert.equal(res.status, 422);
    assert.equal(res.body.data.code, "VALIDATION_ERROR");
    assert.deepEqual(Object.keys(res.body.data.details).sort(), ["email", "name", "password"]);
  });
});

describe("login", () => {
  test("works with the right password, in any email case", async () => {
    const { user, password } = await createUser({ email: "login@example.com" });
    const res = await t.api().post("/api/v1/auth/login").send({ email: "LOGIN@example.com", password });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.user.id, user.id);
    assert.ok(res.body.data.token);
  });

  test("a wrong password and an unknown email get the same answer", async () => {
    await createUser({ email: "login@example.com" });
    const wrong = await t
      .api()
      .post("/api/v1/auth/login")
      .send({ email: "login@example.com", password: "wrong-password" });
    const unknown = await t
      .api()
      .post("/api/v1/auth/login")
      .send({ email: "nobody@example.com", password: "wrong-password" });
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(wrong.body.message, unknown.body.message);
  });
});

describe("protected routes", () => {
  test("/me needs a valid token", async () => {
    assert.equal((await t.api().get("/api/v1/auth/me")).body.data.code, "NO_TOKEN");
    assert.equal((await t.api().get("/api/v1/auth/me").set(bearer("not.a.token"))).body.data.code, "INVALID_TOKEN");

    const { user, token } = await createUser();
    const res = await t.api().get("/api/v1/auth/me").set(bearer(token));
    assert.equal(res.status, 200);
    assert.equal(res.body.data.user.email, user.email);
  });

  test("a deleted account's token stops working", async () => {
    const { user, token } = await createUser();
    await User.deleteOne({ _id: user._id });
    const res = await t.api().get("/api/v1/auth/me").set(bearer(token));
    assert.equal(res.status, 401);
    assert.equal(res.body.data.code, "USER_NOT_FOUND");
  });

  test("changing the password signs out older sessions and returns a new token", async () => {
    const { token, password } = await createUser();
    const wrong = await t
      .api()
      .post("/api/v1/auth/change-password")
      .set(bearer(token))
      .send({ currentPassword: "nope", newPassword: "a-brand-new-password" });
    assert.equal(wrong.body.data.code, "WRONG_PASSWORD");

    const res = await t
      .api()
      .post("/api/v1/auth/change-password")
      .set(bearer(token))
      .send({ currentPassword: password, newPassword: "a-brand-new-password" });
    assert.equal(res.status, 200);
    assert.equal((await t.api().get("/api/v1/auth/me").set(bearer(token))).body.data.code, "TOKEN_REVOKED");
    assert.equal((await t.api().get("/api/v1/auth/me").set(bearer(res.body.data.token))).status, 200);
  });

  test("guessing the current password is rate-limited per user, with the usual error shape", async () => {
    const { token } = await createUser();
    const attempt = () =>
      t
        .api()
        .post("/api/v1/auth/change-password")
        .set(bearer(token))
        .send({ currentPassword: "wrong-guess", newPassword: "a-brand-new-password" });

    for (let i = 0; i < 5; i += 1) assert.equal((await attempt()).body.data.code, "WRONG_PASSWORD");

    const blocked = await attempt();
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.success, false);
    assert.equal(blocked.body.data.code, "TOO_MANY_REQUESTS");
    assert.ok(blocked.body.requestId);
    assert.ok(blocked.headers["ratelimit-policy"], "standard RateLimit headers are sent");

    // Counted per user: someone else can still change their password.
    const other = await createUser();
    const ok = await t
      .api()
      .post("/api/v1/auth/change-password")
      .set(bearer(other.token))
      .send({ currentPassword: other.password, newPassword: "a-brand-new-password" });
    assert.equal(ok.status, 200);
  });
});
