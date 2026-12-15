import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { pino } from "pino";
import { consumeKafkaStream, createMissingTopics, deadLetterTopic, handleKafkaMessage } from "../src/kafka.js";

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

describe("consumeKafkaStream", () => {
  /** A stream that yields `messages`, then ends, or throws `error` if given. */
  async function* fakeStream(messages, error) {
    for (const message of messages) yield message;
    if (error) throw error;
  }

  const consume = ({ messages = [], error, closing = false, handle = async () => {} }) => {
    const exits = [];
    const result = consumeKafkaStream({
      stream: fakeStream(messages, error),
      handle,
      isClosing: () => closing,
      logger,
      exit: (code) => exits.push(code),
    });
    return result.then((outcome) => ({ outcome, exits }));
  };

  test("handles messages one at a time, in order", async () => {
    const handled = [];
    await consume({
      messages: ["a", "b", "c"],
      closing: true,
      handle: async (message) => {
        handled.push(`start ${message}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
        handled.push(`end ${message}`);
      },
    });
    assert.deepEqual(handled, ["start a", "end a", "start b", "end b", "start c", "end c"]);
  });

  test("a stream that ends while the service is running exits, so it restarts", async () => {
    const { outcome, exits } = await consume({ messages: ["a"] });
    assert.equal(outcome, "exited");
    assert.deepEqual(exits, [1]);
  });

  test("a stream that fails while the service is running exits, so it restarts", async () => {
    const { outcome, exits } = await consume({ error: new Error("group coordinator lost") });
    assert.equal(outcome, "exited");
    assert.deepEqual(exits, [1]);
  });

  test("a handler error (e.g. a failed commit) exits too", async () => {
    const { outcome, exits } = await consume({
      messages: ["a"],
      handle: async () => {
        throw new Error("rebalance in progress");
      },
    });
    assert.equal(outcome, "exited");
    assert.deepEqual(exits, [1]);
  });

  test("ending or failing during shutdown doesn't exit", async () => {
    assert.deepEqual(await consume({ closing: true }), { outcome: "closed", exits: [] });
    assert.deepEqual(await consume({ closing: true, error: new Error("closed") }), { outcome: "closed", exits: [] });
  });
});

describe("createMissingTopics", () => {
  /** An admin client with `topics`; createTopics fails with `createError` if given. */
  function fakeAdmin(topics, { createError, createdByOthers = [] } = {}) {
    const existing = new Set(topics);
    const calls = [];
    return {
      calls,
      listTopics: async () => [...existing],
      createTopics: async (options) => {
        calls.push(options);
        // Another service creates them at the same moment, or Kafka refuses.
        for (const topic of createdByOthers) existing.add(topic);
        if (createError) throw createError;
        for (const topic of options.topics) existing.add(topic);
      },
    };
  }

  test("creates only the topics that are missing", async () => {
    const admin = fakeAdmin(["a"]);
    assert.deepEqual(await createMissingTopics(admin, ["a", "b", "c"]), ["b", "c"]);
    assert.deepEqual(admin.calls, [{ topics: ["b", "c"], partitions: 3, replicas: 1 }]);
  });

  test("does nothing when every topic exists", async () => {
    const admin = fakeAdmin(["a", "b"]);
    assert.deepEqual(await createMissingTopics(admin, ["a", "b"]), []);
    assert.deepEqual(admin.calls, []);
  });

  test("a failure is fine if the topics exist after all (another service created them)", async () => {
    // Whatever the error looks like: its message may not even be enumerable.
    const createError = Object.assign(new Error("Received response with error"), { errors: [{}] });
    const admin = fakeAdmin([], { createError, createdByOthers: ["a", "b"] });
    assert.deepEqual(await createMissingTopics(admin, ["a", "b"]), ["a", "b"]);
  });

  test("a failure is thrown if a topic is still missing", async () => {
    const createError = new Error("Kafka refused");
    const admin = fakeAdmin([], { createError, createdByOthers: ["a"] });
    await assert.rejects(createMissingTopics(admin, ["a", "b"]), /Kafka refused/);
  });

  test("a failure is thrown if Kafka can't be asked again", async () => {
    const createError = new Error("connection lost");
    const admin = fakeAdmin([], { createError });
    let listed = 0;
    const flaky = {
      ...admin,
      listTopics: async () => {
        if (++listed > 1) throw new Error("not reachable");
        return [];
      },
    };
    await assert.rejects(createMissingTopics(flaky, ["a"]), /connection lost/);
  });
});
