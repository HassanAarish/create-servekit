import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createMemoryBroker } from "../src/memory-broker.js";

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
