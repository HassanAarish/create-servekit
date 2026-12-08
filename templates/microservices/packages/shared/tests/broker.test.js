import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { pino } from "pino";
import { createMemoryBroker, handleDelivery } from "../src/index.js";

const logger = pino({ level: "silent" });

/** A stand-in for an amqplib confirm channel that records what the broker code does. */
function fakeChannel() {
  const calls = [];
  return {
    calls,
    sendToQueue: (queue, content, options) => calls.push({ op: "sendToQueue", queue, content, options }),
    waitForConfirms: async () => calls.push({ op: "waitForConfirms" }),
    ack: (msg) => calls.push({ op: "ack", msg }),
  };
}

const message = (payload, headers = {}) => ({
  content: Buffer.from(typeof payload === "string" ? payload : JSON.stringify(payload)),
  fields: { routingKey: "user.registered" },
  properties: { messageId: "m-1", type: "user.registered", headers },
});

describe("handleDelivery", () => {
  test("runs the handler with the payload and acknowledges", async () => {
    const channel = fakeChannel();
    let received;
    const outcome = await handleDelivery({
      channel,
      msg: message({ userId: "u1" }),
      queue: "notes.user.registered",
      handler: async (payload, meta) => (received = { payload, meta }),
      maxAttempts: 3,
      logger,
    });
    assert.equal(outcome, "done");
    assert.deepEqual(received.payload, { userId: "u1" });
    assert.deepEqual(received.meta, { messageId: "m-1", event: "user.registered", attempt: 1 });
    assert.deepEqual(
      channel.calls.map((c) => c.op),
      ["ack"],
    );
  });

  test("a failure is retried: copied to the retry queue with the attempt count, confirmed, then acknowledged", async () => {
    const channel = fakeChannel();
    const outcome = await handleDelivery({
      channel,
      msg: message({ userId: "u1" }),
      queue: "notes.user.registered",
      handler: async () => {
        throw new Error("database busy");
      },
      maxAttempts: 3,
      logger,
    });
    assert.equal(outcome, "retry");
    assert.deepEqual(
      channel.calls.map((c) => c.op),
      ["sendToQueue", "waitForConfirms", "ack"],
    );
    const copy = channel.calls[0];
    assert.equal(copy.queue, "notes.user.registered.retry");
    assert.equal(copy.options.persistent, true);
    assert.equal(copy.options.headers["x-attempts"], 1);
    assert.equal(copy.options.headers["x-last-error"], "database busy");
    assert.equal(copy.options.type, "user.registered", "the original properties are kept");
  });

  test("after the last attempt the message goes to the dead queue", async () => {
    const channel = fakeChannel();
    let attempt;
    const outcome = await handleDelivery({
      channel,
      msg: message({ userId: "u1" }, { "x-attempts": 2 }),
      queue: "notes.user.registered",
      handler: async (_payload, meta) => {
        attempt = meta.attempt;
        throw new Error("still failing");
      },
      maxAttempts: 3,
      logger,
    });
    assert.equal(attempt, 3);
    assert.equal(outcome, "dead");
    assert.equal(channel.calls[0].queue, "notes.user.registered.dead");
    assert.equal(channel.calls[0].options.headers["x-attempts"], 3);
  });

  test("a message that isn't valid JSON goes straight to the dead queue", async () => {
    const channel = fakeChannel();
    let called = false;
    const outcome = await handleDelivery({
      channel,
      msg: message("{not json"),
      queue: "q",
      handler: async () => (called = true),
      maxAttempts: 3,
      logger,
    });
    assert.equal(outcome, "dead");
    assert.equal(called, false);
    assert.equal(channel.calls[0].queue, "q.dead");
  });
});

describe("memory broker", () => {
  test("delivers published events to subscribers and records them", async () => {
    const broker = createMemoryBroker();
    const seen = [];
    broker.subscribe("user.registered", async (payload) => seen.push(payload));
    await broker.publish("user.registered", { userId: "u1" });
    await broker.publish("other.event", { x: 1 });
    assert.deepEqual(seen, [{ userId: "u1" }]);
    assert.deepEqual(
      broker.published.map((p) => p.event),
      ["user.registered", "other.event"],
    );
  });
});
