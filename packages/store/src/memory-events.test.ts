import { expect, it } from "vitest";
import type { EventQueue } from "./events.js";
import { createMemoryEventState, MemoryEventStore } from "./memory-events.js";

it("refuses to reap until it can tell which runs are settled, and keeps every event", async () => {
  const now = new Date("2026-12-04T10:00:00Z");
  const store: EventQueue = new MemoryEventStore({ state: createMemoryEventState(), now: () => now });
  const event = await store.enqueue({ name: "node.run-1.start", payload: {}, runId: "run-1" });

  const error = await store.reapSettledRunEvents(new Date("2026-12-05T10:00:00Z")).catch((caught: unknown) => caught);

  expect({ error, kept: (await store.get(event.id)) !== null }).toMatchObject({
    error: new Error("MemoryEventStore.reapSettledRunEvents: waits for the in-memory run store, which knows which runs are settled"),
    kept: true,
  });
});
