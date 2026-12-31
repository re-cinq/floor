import { expect, it } from "vitest";
import { describeOnEachStore, fakeRunId } from "./store-harness.fixtures.js";

describeOnEachStore("EventStore.dropQueued of aborts", ({ events: store }) => {
  it("drops a queued abort of a visit with no report, and one with no visit at all", async () => {
    const runId = fakeRunId();

    await store().enqueue({ name: "station_run.abort", payload: { visitId: "00000000-0000-4000-8000-999999999999" }, runId });
    await store().enqueue({ name: "station_run.abort", payload: {}, runId });
    await store().dropQueued(runId);

    const events = await store().listByRun(runId);

    expect(events.map((event) => event.droppedAt !== null)).toEqual([true, true]);
  });

  it("drops a queued abort whose visitId is not a string, and work named only like a kept event", async () => {
    const runId = fakeRunId();
    const queued = [
      { name: "station_run.abort", payload: { visitId: 42 } },
      { name: "station_run.abort", payload: { visitId: { id: "x" } } },
      { name: "station_run.reported_late", payload: {} },
      { name: "internalized.start", payload: {} },
      { name: "station_run.dispatch", payload: {} },
    ];

    for (const event of queued) await store().enqueue({ ...event, runId });
    await store().dropQueued(runId);

    const events = await store().listByRun(runId);

    expect(events.map((event) => ({ name: event.name, dropped: event.droppedAt !== null }))).toEqual(queued.map(({ name }) => ({ name, dropped: true })));
  });
});
