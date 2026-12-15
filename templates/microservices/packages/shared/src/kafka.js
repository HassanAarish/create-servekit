import { randomUUID } from "node:crypto";
import { Admin, Consumer, Producer, stringDeserializers, stringSerializers } from "@platformatic/kafka";
import { EVENTS } from "./events.js";
import { MAX_ATTEMPTS, RETRY_DELAY_MS, sleep } from "./retry.js";

/**
 * Kafka, the way every service uses it:
 *
 * - Each event has its own topic, named after the event ("user.registered"). Topics for
 *   every event in events.js are created on startup if they don't exist yet.
 * - Each service is its own consumer group, so every service receives every event, and
 *   several instances of one service share the topic's partitions between them.
 * - The producer is idempotent and waits for Kafka to store each event.
 * - Offsets are committed only after the handler succeeds. A handler that throws is
 *   retried after RETRY_DELAY_MS, up to MAX_ATTEMPTS times in all; then the event is
 *   written to a dead-letter topic, "<event>.<service>.dead", and the service moves on.
 *   (While an event is being retried, later events on the same partition wait: that
 *   keeps them in order.)
 * - Delivery is at-least-once: a handler can see the same event twice, so make it
 *   idempotent (an upsert, or a unique index).
 */
export const PARTITIONS = 3;

export const deadLetterTopic = (event, service) => `${event}.${service}.dead`;

export function createKafkaBroker({
  brokers,
  service,
  logger,
  maxAttempts = MAX_ATTEMPTS,
  retryDelayMs = RETRY_DELAY_MS,
  connectAttempts = 12,
}) {
  const subscriptions = new Map(); // event → handler
  let producer = null;
  let consumer = null;
  let stream = null;
  let closing = false;

  /** Creates any missing topics. Throws while Kafka isn't reachable. */
  async function ensureTopics(topics) {
    const admin = new Admin({ clientId: `${service}-admin`, bootstrapBrokers: brokers });
    try {
      const created = await createMissingTopics(admin, topics);
      if (created.length) logger.info({ topics: created }, "Created Kafka topics");
    } finally {
      await admin.close();
    }
  }

  return {
    /** Registers a handler. Call before connect(). handler(payload, { messageId, attempt, event }) */
    subscribe(event, handler) {
      subscriptions.set(event, handler);
    },

    /** Connects, waiting for Kafka if it's still starting (gives up after about a minute). */
    async connect() {
      const topics = [
        ...Object.values(EVENTS),
        ...[...subscriptions.keys()].map((event) => deadLetterTopic(event, service)),
      ];
      for (let attempt = 1; ; attempt++) {
        try {
          await ensureTopics(topics);
          break;
        } catch (err) {
          if (attempt >= connectAttempts) throw err;
          const retryInMs = Math.min(500 * 2 ** (attempt - 1), 10_000);
          logger.warn({ attempt, retryInMs, reason: err.message }, "Kafka unavailable; retrying");
          await sleep(retryInMs);
        }
      }

      producer = new Producer({
        clientId: service,
        bootstrapBrokers: brokers,
        serializers: stringSerializers,
        idempotent: true,
      });
      // Connect now, rather than on the first publish, so the health check is accurate from the start.
      await producer.metadata({ topics: Object.values(EVENTS) });

      if (subscriptions.size) {
        consumer = new Consumer({
          groupId: service,
          clientId: service,
          bootstrapBrokers: brokers,
          deserializers: stringDeserializers,
        });
        stream = await consumer.consume({
          topics: [...subscriptions.keys()],
          autocommit: false,
          mode: "committed", // continue where this service left off…
          fallbackMode: "earliest", // …or, the first time, from the oldest event
          sessionTimeout: 10_000,
          heartbeatInterval: 500,
        });
        stream.on("error", (err) => logger.error({ err }, "Kafka consumer error"));
        void consumeKafkaStream({
          stream,
          handle: (message) =>
            handleKafkaMessage({
              message,
              handler: subscriptions.get(message.topic),
              producer,
              deadTopic: deadLetterTopic(message.topic, service),
              maxAttempts,
              retryDelayMs,
              logger,
            }),
          isClosing: () => closing,
          logger,
        });
      }
      logger.info({ subscriptions: [...subscriptions.keys()] }, "Kafka ready");
    },

    /** Publishes an event and waits until Kafka has stored it. Throws if it's unavailable. */
    async publish(event, payload, { key } = {}) {
      if (!producer) throw new Error("Kafka is not connected");
      await producer.send({
        messages: [
          {
            topic: event,
            // Events with the same key go to the same partition, so they stay in order.
            key: key ?? randomUUID(),
            value: JSON.stringify(payload),
            headers: { "message-id": randomUUID(), event, service },
          },
        ],
      });
    },

    /** True while the producer (and the consumer, if any) are connected to Kafka. */
    isConnected: () => !closing && Boolean(producer?.isConnected()) && (consumer ? consumer.isConnected() : true),

    async close() {
      closing = true;
      await stream?.close().catch(() => {});
      await consumer?.close().catch(() => {});
      await producer?.close().catch(() => {});
    },
  };
}

/**
 * Creates those of `topics` that don't exist yet, and returns them. If creating them
 * fails, it checks again: another service starting at the same moment may have created
 * them, which is fine. It throws only if some are still missing.
 */
export async function createMissingTopics(admin, topics) {
  const missingFrom = async (wanted) => {
    const existing = new Set(await admin.listTopics());
    return wanted.filter((topic) => !existing.has(topic));
  };
  const missing = await missingFrom(topics);
  if (!missing.length) return [];
  try {
    await admin.createTopics({ topics: missing, partitions: PARTITIONS, replicas: 1 });
  } catch (err) {
    const stillMissing = await missingFrom(missing).catch(() => missing);
    if (stillMissing.length) throw err;
  }
  return missing;
}

/**
 * Reads the consumer stream one message at a time, so offsets are committed in order.
 *
 * If it stops while the service isn't shutting down, whether with an error or by simply
 * ending, the process exits so Docker or the platform restarts it. Carrying on would leave
 * the service running without a consumer while its health check still passes. The message
 * being handled wasn't committed, so Kafka delivers it again after the restart.
 */
export async function consumeKafkaStream({ stream, handle, isClosing, logger, exit = (code) => process.exit(code) }) {
  try {
    for await (const message of stream) {
      await handle(message);
    }
  } catch (err) {
    if (isClosing()) return "closed";
    logger.fatal({ err }, "Kafka consumer stopped; exiting so the service restarts");
    exit(1);
    return "exited";
  }
  if (isClosing()) return "closed";
  logger.fatal("Kafka consumer stream ended unexpectedly; exiting so the service restarts");
  exit(1);
  return "exited";
}

const header = (message, name) => {
  const value = message.headers?.get(name);
  return value === undefined ? undefined : String(value);
};

/**
 * Handles one message: runs the handler (retrying after a failure), then commits the
 * offset. After the last attempt, or straight away for a message that isn't valid JSON,
 * the event is written to the dead-letter topic before the offset is committed, so it's
 * never lost.
 */
export async function handleKafkaMessage({
  message,
  handler,
  producer,
  deadTopic,
  maxAttempts,
  retryDelayMs,
  logger,
  wait = sleep,
}) {
  const meta = { messageId: header(message, "message-id"), event: message.topic };

  let payload;
  let failure;
  try {
    payload = JSON.parse(message.value);
  } catch (err) {
    failure = err;
  }

  for (let attempt = 1; !failure && attempt <= maxAttempts; attempt++) {
    try {
      await handler(payload, { ...meta, attempt });
    } catch (err) {
      if (attempt === maxAttempts) {
        failure = err;
        break;
      }
      logger.warn({ err, ...meta, attempt }, "Event handler failed (will retry)");
      await wait(retryDelayMs);
      continue;
    }
    // Outside the try: a commit error must not count as a handler failure (the handler
    // would run again). It's thrown to the consumer loop instead.
    await message.commit();
    return "done";
  }

  logger.error({ err: failure, ...meta }, "Event handler failed (moved to the dead-letter topic)");
  await producer.send({
    messages: [
      {
        topic: deadTopic,
        key: message.key ?? undefined,
        value: message.value,
        headers: {
          "message-id": meta.messageId ?? "",
          event: message.topic,
          "x-last-error": String(failure?.message ?? failure).slice(0, 500),
        },
      },
    ],
  });
  await message.commit();
  return "dead";
}
