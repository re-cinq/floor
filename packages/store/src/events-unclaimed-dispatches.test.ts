import { expect, it } from "vitest";
import { describeOnEachStore, fakeRunId } from "./store-harness.fixtures.js";

const NOW = new Date("2025-06-01T12:00:00Z");
const OLD = new Date("2025-06-01T00:00:00Z");
const RECENT = new Date("2025-06-01T11:59:00Z");

describeOnEachStore("EventStore.unclaimedDispatches", ({ events: store }) => {
  it("finds none when the old dispatches are claimed or dropped, the other event is not a dispatch and the unclaimed one is recent", async () => {
    const dispatch = "station_run.dispatch";
    await store(() => OLD).enqueue({ name: dispatch, payload: {}, runId: fakeRunId(), tags: ["gpu"] });
    await store(() => OLD).claim({ names: [dispatch], tags: ["gpu"], limit: 1, claimedBy: "worker" });
    const droppedRunId = fakeRunId();
    await store(() => OLD).enqueue({ name: dispatch, payload: {}, runId: droppedRunId });
    await store(() => OLD).dropQueued(droppedRunId);
    await store(() => OLD).enqueue({ name: "station_run.abort", payload: {}, runId: fakeRunId() });
    await store(() => RECENT).enqueue({ name: dispatch, payload: {}, runId: fakeRunId() });

    const found = await store().unclaimedDispatches(NOW);

    expect(found).toEqual([]);
  });

  it("finds the old unclaimed dispatch, but not one exactly at the window's edge nor an acked or dead one", async () => {
    const dispatch = "station_run.dispatch";
    const windowEdge = new Date(NOW.getTime() - 30 * 60_000);
    const acked = await store(() => OLD).enqueue({ name: dispatch, payload: {}, runId: fakeRunId() });
    await store(() => OLD).claim({ names: [dispatch], limit: 1, claimedBy: "worker" });
    await store(() => OLD).ack(acked.id);
    const dead = await store(() => OLD).enqueue({ name: dispatch, payload: {}, runId: fakeRunId() });
    await store(() => OLD).deadLetter(dead.id, "gave up");
    await store(() => windowEdge).enqueue({ name: dispatch, payload: {}, runId: fakeRunId() });
    const oldUnclaimed = await store(() => OLD).enqueue({ name: dispatch, payload: {}, runId: fakeRunId() });

    const found = await store().unclaimedDispatches(NOW);

    expect(found.map((event) => event.id)).toEqual([oldUnclaimed.id]);
  });
});
