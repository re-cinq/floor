import { expect, it } from "vitest";
import { MAX_EVENT_ATTEMPTS } from "@re-cinq/floor-assembly-lines";
import { runScenarios } from "./assembly-run-store.fixtures.js";
import { describeOnEachStore, type StoreHarnessWith } from "./store-harness.fixtures.js";

const SECRET_REFUSED = "station run names the secret NPM_TOKEN";
const POD_LOST = "the pod did not start";

function dispatchedScenarios(harness: StoreHarnessWith<"runs" | "definitions">) {
  const scenarios = runScenarios(harness);

  async function openEntryVisitWithDispatch() {
    const opened = await scenarios.openEntryVisit();
    const runEvents = await scenarios.events().listByRun(opened.runId);
    const dispatch = runEvents.find((event) => event.name === "station_run.dispatch")!;

    return { ...opened, dispatchId: dispatch.id, tags: dispatch.tags };
  }

  return { ...scenarios, openEntryVisitWithDispatch };
}

describeOnEachStore("RunStore.visitsGivenUp", (harness) => {
  const { store, events, openEntryVisitWithDispatch } = dispatchedScenarios(harness);

  async function failTimes(eventId: string, times: number): Promise<void> {
    for (let attempt = 0; attempt < times; attempt++) await events().fail(eventId, POD_LOST);
  }

  it.each([0, 1, MAX_EVENT_ATTEMPTS - 1])("returns nothing for an open visit whose dispatch has failed %i times and is still queued", async (times) => {
    const { dispatchId } = await openEntryVisitWithDispatch();
    await failTimes(dispatchId, times);

    expect(await store().visitsGivenUp()).toEqual([]);
  });

  it("returns nothing for a visit that reported success, though its dispatch is dead", async () => {
    const { visitId, dispatchId } = await openEntryVisitWithDispatch();
    await events().deadLetter(dispatchId, SECRET_REFUSED);
    await store().report(visitId, { outcome: "success" });

    expect(await store().visitsGivenUp()).toEqual([]);
  });

  it("returns nothing for a visit whose run was cancelled, though its claimed dispatch is dead", async () => {
    const { runId, dispatchId, tags } = await openEntryVisitWithDispatch();
    await events().claim({ names: ["station_run.dispatch"], tags, limit: 1, claimedBy: "worker-1" });
    await store().cancel(runId, "no longer needed");
    await events().deadLetter(dispatchId, SECRET_REFUSED);

    expect(await store().visitsGivenUp()).toEqual([]);
  });

  it("returns the visit and station run names the secret NPM_TOKEN for a dispatch dead-lettered with it", async () => {
    const { visitId, dispatchId } = await openEntryVisitWithDispatch();
    await events().deadLetter(dispatchId, SECRET_REFUSED);

    expect(await store().visitsGivenUp()).toEqual([{ visitId, error: SECRET_REFUSED }]);
  });

  it("returns the visit and the pod did not start for a dispatch that died at its eighth fail", async () => {
    const { visitId, dispatchId } = await openEntryVisitWithDispatch();
    await failTimes(dispatchId, MAX_EVENT_ATTEMPTS);

    expect(await store().visitsGivenUp()).toEqual([{ visitId, error: POD_LOST }]);
  });
}, { needs: ["runs", "definitions"] });

describeOnEachStore("RunStore.report on a visit whose dispatch died", (harness) => {
  const { store, events, openEntryVisitWithDispatch } = dispatchedScenarios(harness);

  async function abortsAfterFailedReport({ runId, visitId }: { runId: string; visitId: string }) {
    await store().report(visitId, { outcome: "failed", error: POD_LOST });
    const runEvents = await events().listByRun(runId);

    return runEvents.filter((event) => event.name === "station_run.abort").map(({ payload, tags }) => ({ payload, tags }));
  }

  it("enqueues one station_run.abort with the dispatch's tags for a dispatch claimed and failed until dead", async () => {
    const opened = await openEntryVisitWithDispatch();
    await events().claim({ names: ["station_run.dispatch"], tags: opened.tags, limit: 1, claimedBy: "worker-1" });
    for (let attempt = 0; attempt < MAX_EVENT_ATTEMPTS; attempt++) await events().fail(opened.dispatchId, POD_LOST);

    expect(await abortsAfterFailedReport(opened)).toEqual([{ payload: { visitId: opened.visitId }, tags: opened.tags }]);
  });

  it("enqueues no station_run.abort for a dispatch dead-lettered with nobody having claimed it", async () => {
    const opened = await openEntryVisitWithDispatch();
    await events().deadLetter(opened.dispatchId, SECRET_REFUSED);

    expect(await abortsAfterFailedReport(opened)).toEqual([]);
  });
}, { needs: ["runs", "definitions"] });
