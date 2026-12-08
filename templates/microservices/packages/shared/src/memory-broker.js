import { randomUUID } from "node:crypto";

/**
 * The same interface as the real broker, without one, for tests: publish() delivers to this process's
 * own subscribers and records what was published.
 */
export function createMemoryBroker() {
  const subscriptions = new Map();
  const published = [];
  return {
    published,
    subscribe: (event, handler) => void subscriptions.set(event, handler),
    connect: async () => {},
    async publish(event, payload, _options = {}) {
      published.push({ event, payload });
      await subscriptions.get(event)?.(structuredClone(payload), { messageId: randomUUID(), event, attempt: 1 });
    },
    /** Delivers an event to the subscriber as if it came from the broker (e.g. to test redelivery). */
    async deliver(event, payload, meta = {}) {
      const handler = subscriptions.get(event);
      if (!handler) throw new Error(`No subscriber for ${event}`);
      await handler(structuredClone(payload), { messageId: randomUUID(), event, attempt: 1, ...meta });
    },
    isConnected: () => true,
    close: async () => {},
  };
}
