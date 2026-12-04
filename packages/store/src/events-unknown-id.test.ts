import { expect, it } from "vitest";
import type { EventQueue } from "./events.js";
import { describeOnEachStore, fakeRunId } from "./store-harness.fixtures.js";

const unknownIdCalls = [
  { method: "fail", id: "900000000000097", call: (store: EventQueue, id: string) => store.fail(id, "boom") },
  { method: "ack", id: "900000000000096", call: (store: EventQueue, id: string) => store.ack(id) },
  { method: "deadLetter", id: "900000000000095", call: (store: EventQueue, id: string) => store.deadLetter(id, "boom") },
];

describeOnEachStore("EventStore, on an event id it never issued", ({ events: store }) => {
  it.each(unknownIdCalls)("ignores $method on an unknown id and leaves the claimable and dead counts as they were", async ({ id, call }) => {
    await store().enqueue({ name: `node.${fakeRunId()}.start`, payload: {}, runId: fakeRunId() });
    const claimableBefore = await store().claimableCount();
    const deadBefore = await store().deadCount();

    const result = await call(store(), id);

    expect({
      result,
      claimableDelta: (await store().claimableCount()) - claimableBefore,
      deadDelta: (await store().deadCount()) - deadBefore,
    }).toEqual({ result: undefined, claimableDelta: 0, deadDelta: 0 });
  });

  it("finds nothing for get on an unknown id", async () => {
    await store().enqueue({ name: `node.${fakeRunId()}.start`, payload: {}, runId: fakeRunId() });

    expect(await store().get("900000000000094")).toBeNull();
  });
});
