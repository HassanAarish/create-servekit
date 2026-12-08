/**
 * Checks a running generated microservices project end to end, through its gateway.
 * Used by CI after `docker compose up`:  node scripts/check-microservices.mjs http://localhost:3000
 *
 * The welcome note proves the whole event path: auth publishes user.registered to
 * the message broker, and the notes service consumes it.
 */
import assert from "node:assert/strict";

const base = `${process.argv[2] ?? "http://localhost:3000"}/api/v1`;

async function call(method, path, { token, body, headers = {} } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(body && { "content-type": "application/json" }),
      ...(token && { authorization: `Bearer ${token}` }),
      ...headers,
    },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

function step(name) {
  console.log(`✓ ${name}`);
}

const health = await call("GET", "/health");
assert.equal(health.status, 200, JSON.stringify(health.body));
assert.deepEqual(health.body.data.services, { auth: "up", notes: "up" });
step("gateway, auth and notes are healthy");

const email = `ci-${Date.now()}@example.com`;
const signup = await call("POST", "/auth/signup", { body: { name: "Ada", email, password: "a-long-password" } });
assert.equal(signup.status, 201, JSON.stringify(signup.body));
const { token } = signup.body.data;
step("signed up through the gateway");

const me = await call("GET", "/auth/me", { token });
assert.equal(me.body.data.user.email, email);
step("/auth/me knows who we are");

let welcome;
for (let i = 0; i < 60 && !welcome; i++) {
  const notes = await call("GET", "/notes", { token });
  welcome = notes.body?.data?.notes?.find((n) => n.kind === "welcome");
  if (!welcome) await new Promise((r) => setTimeout(r, 500));
}
assert.ok(welcome, "no welcome note within 30 seconds: user.registered didn't get from auth to notes");
assert.equal(welcome.title, "Welcome, Ada!");
step("user.registered went from auth through the message broker to notes (welcome note created)");

const spoofed = await call("GET", "/notes", { headers: { "x-user-id": signup.body.data.user.id } });
assert.equal(spoofed.status, 401);
step("the x-user-id header can't be faked without a token");

const created = await call("POST", "/notes", { token, body: { title: "From CI" } });
assert.equal(created.status, 201);
const list = await call("GET", "/notes", { token });
assert.equal(list.body.data.notes.length, 2);
const removed = await call("DELETE", `/notes/${created.body.data.note.id}`, { token });
assert.equal(removed.status, 200);
step("notes can be created, listed and deleted");

console.log("\nAll microservices checks passed.");
