import { expect, it } from "vitest";
import { describeOnEachStore, FIXED_NOW, fakeRunId } from "./store-harness.fixtures.js";

describeOnEachStore("EventStore.pendingByName", ({ events: store }) => {
  it("finds nothing pending when the name's only events are acked, dead and dropped", async () => {
    const name = `node.${fakeRunId()}.start`;
    const runId = fakeRunId();
    const acked = await store().enqueue({ name, payload: {}, runId });
    const dead = await store().enqueue({ name, payload: {}, runId });
    await store().claim({ names: [name], limit: 2, claimedBy: "worker" });
    await store().ack(acked.id);
    await store().deadLetter(dead.id, "boom");
    await store().enqueue({ name, payload: {}, runId });
    await store().dropByName(name);

    expect(await store().pendingByName(name)).toBeNull();
  });

  it("finds the pending event scheduled last, ignoring a dropped later one and other names", async () => {
    const name = `node.${fakeRunId()}.start`;
    const runId = fakeRunId();
    const hour = 60 * 60 * 1000;
    const hoursFromNow = (hours: number) => new Date(FIXED_NOW.getTime() + hours * hour);
    await store().enqueue({ name, payload: {}, runId, availableAt: hoursFromNow(0) });
    const laterEvent = await store().enqueue({ name, payload: {}, runId, availableAt: hoursFromNow(1) });
    await store().enqueue({ name: `${name}.other`, payload: {}, runId, availableAt: hoursFromNow(3) });
    const droppedRunId = fakeRunId();
    await store().enqueue({ name, payload: {}, runId: droppedRunId, availableAt: hoursFromNow(4) });
    await store().dropQueued(droppedRunId);

    const found = await store().pendingByName(name);

    expect(found?.id).toEqual(laterEvent.id);
  });

  it("keeps the later-scheduled event when an earlier-scheduled one is enqueued after it", async () => {
    const name = `node.${fakeRunId()}.start`;
    const runId = fakeRunId();
    const hour = 60 * 60 * 1000;
    const laterEvent = await store().enqueue({ name, payload: {}, runId, availableAt: new Date(FIXED_NOW.getTime() + hour) });
    await store().enqueue({ name, payload: {}, runId, availableAt: FIXED_NOW });

    const found = await store().pendingByName(name);

    expect(found?.id).toEqual(laterEvent.id);
  });

  it("takes the event enqueued last when two are scheduled for the same time", async () => {
    const name = `node.${fakeRunId()}.start`;
    const runId = fakeRunId();
    await store().enqueue({ name, payload: {}, runId, availableAt: FIXED_NOW });
    const lastEvent = await store().enqueue({ name, payload: {}, runId, availableAt: FIXED_NOW });

    const found = await store().pendingByName(name);

    expect(found?.id).toEqual(lastEvent.id);
  });
});
