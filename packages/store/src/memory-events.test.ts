import { expect, it } from "vitest";
import type { EventQueue, FloorEvent } from "./events.js";
import { createMemoryEventState, MemoryEventStore } from "./memory-events.js";

const now = new Date("2026-12-04T10:00:00Z");

function createStore(): EventQueue {
  return new MemoryEventStore({ state: createMemoryEventState(), now: () => now, settledAt: () => undefined });
}

it("hands out copies from enqueue and get, so changing one does not change the stored event", async () => {
  const store = createStore();
  const enqueued = await store.enqueue({ name: "node.run-1.start", payload: { count: 1 }, runId: "run-1" });
  enqueued.payload = { count: 2 };
  enqueued.ackedAt = now;
  const fetched = (await store.get(enqueued.id))!;
  fetched.payload = { count: 3 };
  fetched.ackedAt = now;

  const stored = (await store.get(enqueued.id))!;

  expect({ payload: stored.payload, ackedAt: stored.ackedAt, claimable: await store.claimableCount() }).toEqual({ payload: { count: 1 }, ackedAt: null, claimable: 1 });
});

it("hands out copies from claim, so changing a claimed event does not release or change it", async () => {
  const store = createStore();
  const { id } = await store.enqueue({ name: "node.run-1.start", payload: { count: 1 }, runId: "run-1" });
  const [claimed] = await store.claim({ names: ["node.run-1.start"], limit: 1, claimedBy: "worker-1" });
  claimed!.claimedAt = null;
  claimed!.payload = { count: 2 };

  const reclaimed = await store.claim({ names: ["node.run-1.start"], limit: 1, claimedBy: "worker-2" });

  expect({ reclaimed, payload: (await store.get(id))!.payload }).toEqual({ reclaimed: [], payload: { count: 1 } });
});

const dispatchName = "station_run.dispatch";
const dayLater = new Date("2026-12-05T10:00:00Z");

it.each<{ reader: string; read: (store: EventQueue) => Promise<FloorEvent | undefined> }>([
  { reader: "listByRun", read: async (store) => (await store.listByRun("run-1"))[0] },
  { reader: "feed", read: async (store) => (await store.feed({ limit: 10 })).items[0] },
  { reader: "pendingByName", read: async (store) => (await store.pendingByName(dispatchName)) ?? undefined },
  { reader: "unclaimedDispatches", read: async (store) => (await store.unclaimedDispatches(dayLater))[0] },
  { reader: "enqueue on a repeated dedupe key", read: (store) => store.enqueue({ name: dispatchName, payload: {}, dedupeKey: "key-1" }) },
])("hands out a copy from $reader, so changing it does not change the stored event", async ({ read }) => {
  const store = createStore();
  const { id } = await store.enqueue({ name: dispatchName, payload: { count: 1 }, runId: "run-1", dedupeKey: "key-1" });
  const handedOut = (await read(store))!;
  handedOut.payload = { count: 2 };

  expect((await store.get(id))!.payload).toEqual({ count: 1 });
});

it("keeps only the open run's renewal when a settled run's events are reaped", async () => {
  const state = createMemoryEventState();
  const store = new MemoryEventStore({ state, now: () => now, settledAt: (runId) => (runId === "run-settled" ? now : null) });
  const settled = await store.enqueue({ name: dispatchName, payload: {}, runId: "run-settled" });
  const open = await store.enqueue({ name: dispatchName, payload: {}, runId: "run-open" });
  await store.claim({ names: [dispatchName], limit: 2, claimedBy: "worker-1" });
  await store.renew(settled.id, "worker-1");
  await store.renew(open.id, "worker-1");

  const reaped = await store.reapSettledRunEvents(dayLater);

  expect({ reaped, renewed: [...state.renewals!.keys()] }).toEqual({ reaped: 1, renewed: [open.id] });
});
