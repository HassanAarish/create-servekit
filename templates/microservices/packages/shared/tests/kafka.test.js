import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { pino } from "pino";
import { deadLetterTopic, handleKafkaMessage } from "../src/kafka.js";

const logger = pino({ level: "silent" });

/** A received Kafka message (string deserializers), recording commits in `log`. */
function message(value, log) {
  return {
    topic: "user.registered",
    key: "user-1",
    value: typeof value === "string" ? value : JSON.stringify(value),
    headers: new Map([["message-id", "m-1"]]),
    commit: async () => log.push("commit"),
  };
}

/** A producer that records what's sent. */
function fakeProducer(log) {
  return { send: async ({ messages }) => log.push({ sent: messages }) };
}

const run = (msg, log, handler, extra = {}) =>
  handleKafkaMessage({
    message: msg,
    handler,
    producer: fakeProducer(log),
    deadTopic: deadLetterTopic("user.registered", "notes"),
    maxAttempts: 3,
    retryDelayMs: 5_000,
    logger,
    wait: async (ms) => log.push(`wait ${ms}`),
    ...extra,
  });

describe("handleKafkaMessage", () => {
  test("runs the handler, then commits the offset", async () => {
    const log = [];
    let received;
    const outcome = await run(message({ userId: "u1" }, log), log, async (payload, meta) => {
      received = { payload, meta };
    });
    assert.equal(outcome, "done");
    assert.deepEqual(received, {
      payload: { userId: "u1" },
      meta: { messageId: "m-1", event: "user.registered", attempt: 1 },
    });
    assert.deepEqual(log, ["commit"]);
  });

  test("a failure is retried after a delay, and the offset is only committed once it succeeds", async () => {
    const log = [];
    let calls = 0;
    const outcome = await run(message({ userId: "u1" }, log), log, async (_payload, meta) => {
      calls++;
      log.push(`attempt ${meta.attempt}`);
      if (calls < 3) throw new Error("database busy");
    });
    assert.equal(outcome, "done");
    assert.deepEqual(log, ["attempt 1", "wait 5000", "attempt 2", "wait 5000", "attempt 3", "commit"]);
  });

  test("after the last attempt the event goes to the dead-letter topic, then the offset is committed", async () => {
    const log = [];
    const outcome = await run(message({ userId: "u1" }, log), log, async () => {
      throw new Error("still failing");
    });
    assert.equal(outcome, "dead");
    const dead = log.find((entry) => entry.sent);
    assert.equal(dead.sent[0].topic, "user.registered.notes.dead");
    assert.equal(dead.sent[0].key, "user-1");
    assert.equal(dead.sent[0].value, JSON.stringify({ userId: "u1" }));
    assert.equal(dead.sent[0].headers["x-last-error"], "still failing");
    assert.equal(log.at(-1), "commit", "committed after the dead letter was stored");
    assert.equal(log.filter((entry) => entry === "wait 5000").length, 2);
  });

  test("a message that isn't valid JSON goes straight to the dead-letter topic", async () => {
    const log = [];
    let called = false;
    const outcome = await run(message("{not json", log), log, async () => {
      called = true;
    });
    assert.equal(outcome, "dead");
    assert.equal(called, false);
    assert.deepEqual(
      log.map((entry) => (entry.sent ? "dead letter" : entry)),
      ["dead letter", "commit"],
    );
  });

  test("a failed commit isn't treated as a failed handler: the handler isn't run again", async () => {
    const log = [];
    let calls = 0;
    const msg = message({ userId: "u1" }, log);
    msg.commit = async () => {
      throw new Error("rebalance in progress");
    };
    await assert.rejects(
      run(msg, log, async () => {
        calls++;
      }),
      /rebalance in progress/,
    );
    assert.equal(calls, 1);
    assert.ok(!log.some((entry) => entry.sent), "nothing sent to the dead-letter topic");
  });

  test("if the dead letter can't be written, the offset isn't committed (Kafka redelivers the event)", async () => {
    const log = [];
    await assert.rejects(
      run(
        message({ userId: "u1" }, log),
        log,
        async () => {
          throw new Error("still failing");
        },
        {
          producer: {
            send: async () => {
              throw new Error("Kafka unavailable");
            },
          },
        },
      ),
      /Kafka unavailable/,
    );
    assert.ok(!log.includes("commit"));
  });
});
