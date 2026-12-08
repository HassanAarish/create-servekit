import { randomUUID } from "node:crypto";
import amqp from "amqplib";

/**
 * RabbitMQ, the way every service uses it:
 *
 * - Events are published to one durable topic exchange, "events", with the event name
 *   as the routing key. Messages are persistent and confirmed by RabbitMQ.
 * - Each subscribing service gets its own durable queue per event, "<service>.<event>",
 *   so every service receives every event, and a service with several instances shares
 *   the work between them.
 * - A handler that throws is retried after RETRY_DELAY_MS, up to MAX_ATTEMPTS times in
 *   all, through a "<queue>.retry" queue. After that the message is parked in
 *   "<queue>.dead" to look at later, instead of being lost or retried forever.
 * - Delivery is at-least-once: a handler can see the same event twice, so make it
 *   idempotent (an upsert, or a unique index).
 * - If RabbitMQ goes away, the connection is re-established automatically, and the
 *   exchange, queues and consumers are set up again.
 */
export const EXCHANGE = "events";
export const MAX_ATTEMPTS = 3;
export const RETRY_DELAY_MS = 5_000;

export function createRabbitBroker({
  url,
  service,
  logger,
  maxAttempts = MAX_ATTEMPTS,
  retryDelayMs = RETRY_DELAY_MS,
}) {
  const subscriptions = new Map(); // event → handler
  let connection = null;
  let channel = null; // the current confirm channel; null while disconnected

  /** Runs after every (re)connection: declares everything and starts the consumers. */
  async function setup(model) {
    const ch = await model.createConfirmChannel();
    ch.on("error", (err) => logger.error({ err }, "RabbitMQ channel error"));
    await ch.assertExchange(EXCHANGE, "topic", { durable: true });
    await ch.prefetch(10);
    for (const [event, handler] of subscriptions) {
      const queue = `${service}.${event}`;
      await ch.assertQueue(queue, { durable: true });
      // Failed messages wait here, then go back to the main queue (dead-lettering via the default exchange).
      await ch.assertQueue(`${queue}.retry`, {
        durable: true,
        arguments: { "x-message-ttl": retryDelayMs, "x-dead-letter-exchange": "", "x-dead-letter-routing-key": queue },
      });
      await ch.assertQueue(`${queue}.dead`, { durable: true });
      await ch.bindQueue(queue, EXCHANGE, event);
      await ch.consume(
        queue,
        (msg) => msg && handleDelivery({ channel: ch, msg, queue, handler, maxAttempts, logger }),
      );
    }
    channel = ch;
    logger.info({ subscriptions: [...subscriptions.keys()] }, "RabbitMQ ready");
  }

  return {
    /** Registers a handler. Call before connect(). handler(payload, { messageId, attempt, event }) */
    subscribe(event, handler) {
      subscriptions.set(event, handler);
    },

    /** Connects, waiting for RabbitMQ if it's still starting (gives up after about a minute). */
    async connect() {
      connection = await amqp.connect(url, {
        // waitForConnect: false lets the listeners below report the first attempts too.
        recovery: { initialDelay: 500, maxDelay: 10_000, initialMaxRetries: 12, waitForConnect: false, setup },
      });
      connection.on("error", (err) => logger.warn({ err }, "RabbitMQ connection error"));
      connection.on("reconnect-scheduled", ({ attempt, delay, error }) =>
        logger.warn(
          { attempt, retryInMs: Math.round(delay), reason: error?.message },
          "RabbitMQ unavailable; retrying",
        ),
      );
      connection.on("disconnect", (err) => {
        channel = null;
        logger.warn({ err }, "RabbitMQ disconnected; reconnecting");
      });
      connection.on("reconnect-failed", (err) => logger.error({ err }, "RabbitMQ reconnection gave up"));
      await connection.waitForConnect();
    },

    /** Publishes an event and waits until RabbitMQ has stored it. Throws if it's unavailable. */
    async publish(event, payload) {
      if (!channel) throw new Error("RabbitMQ is not connected");
      channel.publish(EXCHANGE, event, Buffer.from(JSON.stringify(payload)), {
        persistent: true,
        contentType: "application/json",
        messageId: randomUUID(),
        timestamp: Math.floor(Date.now() / 1000),
        type: event,
        appId: service,
      });
      await channel.waitForConfirms();
    },

    isConnected: () => channel !== null,

    async close() {
      channel = null;
      await connection?.close();
    },
  };
}

/**
 * Handles one delivery: runs the handler, then acknowledges the message, or moves it
 * to the retry or dead queue. The copy is confirmed by RabbitMQ before the original
 * is acknowledged, so a message is never lost in between.
 */
export async function handleDelivery({ channel, msg, queue, handler, maxAttempts, logger }) {
  const headers = msg.properties.headers ?? {};
  const attempt = Number(headers["x-attempts"] ?? 0) + 1;
  const meta = { messageId: msg.properties.messageId, event: msg.properties.type ?? msg.fields.routingKey, attempt };

  let outcome;
  let failure;
  try {
    const payload = JSON.parse(msg.content.toString("utf8"));
    await handler(payload, meta);
    outcome = "done";
  } catch (err) {
    failure = err;
    // Unreadable messages will never succeed, so they go straight to the dead queue.
    outcome = err instanceof SyntaxError || attempt >= maxAttempts ? "dead" : "retry";
  }

  if (outcome !== "done") {
    logger[outcome === "dead" ? "error" : "warn"](
      { err: failure, ...meta, queue },
      `Event handler failed (${outcome === "dead" ? "moved to the dead queue" : "will retry"})`,
    );
    channel.sendToQueue(`${queue}.${outcome}`, msg.content, {
      ...msg.properties,
      persistent: true,
      headers: { ...headers, "x-attempts": attempt, "x-last-error": String(failure?.message ?? failure).slice(0, 500) },
    });
    await channel.waitForConfirms();
  }
  channel.ack(msg);
  return outcome;
}

/**
 * The same interface without RabbitMQ, for tests: publish() delivers to this process's
 * own subscribers and records what was published.
 */
export function createMemoryBroker() {
  const subscriptions = new Map();
  const published = [];
  return {
    published,
    subscribe: (event, handler) => void subscriptions.set(event, handler),
    connect: async () => {},
    async publish(event, payload) {
      published.push({ event, payload });
      await subscriptions.get(event)?.(structuredClone(payload), { messageId: randomUUID(), event, attempt: 1 });
    },
    /** Delivers an event to the subscriber as if it came from RabbitMQ (e.g. to test redelivery). */
    async deliver(event, payload, meta = {}) {
      const handler = subscriptions.get(event);
      if (!handler) throw new Error(`No subscriber for ${event}`);
      await handler(structuredClone(payload), { messageId: randomUUID(), event, attempt: 1, ...meta });
    },
    isConnected: () => true,
    close: async () => {},
  };
}
