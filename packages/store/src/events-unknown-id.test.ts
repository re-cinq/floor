import { expect, it } from "vitest";
import type { EventQueue } from "./events.js";
import { describeOnEachStore, fakeRunId } from "./store-harness.fixtures.js";

const unknownIdCalls = [
  { method: "fail", id: "900000000000097", call: (store: EventQueue, id: string) => store.fail(id, "boom"), answer: undefined },
  { method: "ack", id: "900000000000096", call: (store: EventQueue, id: string) => store.ack(id), answer: undefined },
  { method: "deadLetter", id: "900000000000095", call: (store: EventQueue, id: string) => store.deadLetter(id, "boom"), answer: undefined },
  { method: "renew", id: "900000000000092", call: (store: EventQueue, id: string) => store.renew(id, "worker-a"), answer: false },
];

describeOnEachStore("EventStore, on an event id it never issued", ({ events: store }) => {
  it.each(unknownIdCalls)("ignores $method on an unknown id and leaves the claimable and dead counts as they were", async ({ id, call, answer }) => {
    await store().enqueue({ name: `node.${fakeRunId()}.start`, payload: {}, runId: fakeRunId() });
    const claimableBefore = await store().claimableCount();
    const deadBefore = await store().deadCount();

    const result = await call(store(), id);

    expect({
      result,
      claimableDelta: (await store().claimableCount()) - claimableBefore,
      deadDelta: (await store().deadCount()) - deadBefore,
    }).toEqual({ result: answer, claimableDelta: 0, deadDelta: 0 });
  });

  it("ignores noteAnswered on an unknown id and leaves the run's events as they were", async () => {
    const runId = fakeRunId();

    await store().enqueue({ name: `node.${runId}.start`, payload: {}, runId });
    const eventsBefore = await store().listByRun(runId);

    await store().noteAnswered("900000000000093", "visit-that-never-was");

    expect(await store().listByRun(runId)).toEqual(eventsBefore);
  });

  it("finds nothing for get on an unknown id", async () => {
    await store().enqueue({ name: `node.${fakeRunId()}.start`, payload: {}, runId: fakeRunId() });

    expect(await store().get("900000000000094")).toBeNull();
  });
});
