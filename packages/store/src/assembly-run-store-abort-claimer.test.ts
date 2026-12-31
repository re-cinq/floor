import { expect, it } from "vitest";
import { FIXED_NOW, REVIEWER_AGENT_DEFINITION, REVIEW_LINE, runScenarios, startReviewRunOn } from "./assembly-run-store.fixtures.js";
import type { RunStore } from "./run-store.js";
import { describeOnEachStore, type StoreHarnessWith } from "./store-harness.fixtures.js";

const AGENT_TAG = "kind:agent";
const EAST = "cluster:east";
const WEST = "cluster:west";
const AN_HOUR_ON = new Date(FIXED_NOW.getTime() + 3_600_000);

interface Ending {
  ending: string;
  end: (store: RunStore, opened: { runId: string; visitId: string }) => Promise<unknown>;
}

const ENDINGS: Ending[] = [
  { ending: "its success report", end: (store, { visitId }) => store.report(visitId, { outcome: "success" }) },
  { ending: "a cancel of its run", end: (store, { runId }) => store.cancel(runId, "no longer needed") },
  { ending: "a fail of its run", end: (store, { runId }) => store.fail(runId, "broken") },
];

function abortScenarios(harness: StoreHarnessWith<"runs" | "definitions">) {
  const scenarios = runScenarios(harness);

  async function dispatchIdOf(runId: string): Promise<string> {
    const runEvents = await scenarios.events().listByRun(runId);

    return runEvents.find((event) => event.name === "station_run.dispatch")!.id;
  }

  async function claimDispatch(claimedBy: string, now: Date = FIXED_NOW): Promise<void> {
    await harness.events(() => now).claim({ names: ["station_run.dispatch"], tags: [AGENT_TAG, EAST, WEST], limit: 1, claimedBy });
  }

  async function failedBack(claimedBy: string, runId: string): Promise<void> {
    await claimDispatch(claimedBy);
    await scenarios.events().fail(await dispatchIdOf(runId), "the pod did not start");
  }

  async function abortTags(runId: string): Promise<string[][]> {
    const runEvents = await scenarios.events().listByRun(runId);

    return runEvents.filter((event) => event.name === "station_run.abort").map((event) => event.tags);
  }

  return { ...scenarios, dispatchIdOf, claimDispatch, failedBack, abortTags };
}

describeOnEachStore("station_run.abort after a cluster claimed the dispatch", (harness) => {
  const { store, events, openEntryVisit, dispatchIdOf, claimDispatch, failedBack, abortTags } = abortScenarios(harness);

  it.each(ENDINGS)("carries kind:agent and cluster:east after $ending", async ({ end }) => {
    const opened = await openEntryVisit();
    await claimDispatch(EAST);

    await end(store(), opened);

    expect(await abortTags(opened.runId)).toEqual([[AGENT_TAG, EAST]]);
  });

  it.each(ENDINGS)("carries cluster:east after $ending when east acked the dispatch", async ({ end }) => {
    const opened = await openEntryVisit();
    await claimDispatch(EAST);
    await events().ack(await dispatchIdOf(opened.runId));

    await end(store(), opened);

    expect(await abortTags(opened.runId)).toEqual([[AGENT_TAG, EAST]]);
  });

  it.each(ENDINGS)("carries cluster:east after $ending when east failed the dispatch back", async ({ end }) => {
    const opened = await openEntryVisit();
    await failedBack(EAST, opened.runId);

    await end(store(), opened);

    expect(await abortTags(opened.runId)).toEqual([[AGENT_TAG, EAST]]);
  });

  it("carries cluster:west after east failed the dispatch back and west claimed it", async () => {
    const { runId, visitId } = await openEntryVisit();
    await failedBack(EAST, runId);
    await claimDispatch(WEST, AN_HOUR_ON);

    await store().report(visitId, { outcome: "success" });

    expect(await abortTags(runId)).toEqual([[AGENT_TAG, WEST]]);
  });

  it("is claimed by cluster:east and not by cluster:west, which offers kind:agent and claims first", async () => {
    const { visitId } = await openEntryVisit();
    await claimDispatch(EAST);
    await store().report(visitId, { outcome: "success" });

    const west = await events().claim({ names: ["station_run.abort"], tags: [AGENT_TAG, WEST], limit: 1, claimedBy: WEST });
    const east = await events().claim({ names: ["station_run.abort"], tags: [AGENT_TAG, EAST], limit: 1, claimedBy: EAST });

    expect({ west: west.length, east: east.length }).toEqual({ west: 0, east: 1 });
  });

  it("carries cluster:west for the cancelled run west claimed, not cluster:east of the run east claimed", async () => {
    const eastRun = await openEntryVisit();
    await claimDispatch(EAST);
    const westRunId = await startReviewRunOn(store, "github.com/re-cinq/lore", "https://github.com/re-cinq/lore/pull/413");
    await store().openVisit(westRunId, "review", 1);
    await claimDispatch(WEST);

    await store().cancel(westRunId, "no longer needed");

    expect({ west: await abortTags(westRunId), east: await abortTags(eastRun.runId) }).toEqual({ west: [[AGENT_TAG, WEST]], east: [] });
  });

  it("names cluster:east once when the agent definition's own tags name it", async () => {
    const settings = { ...REVIEWER_AGENT_DEFINITION.settings, tags: [EAST] };
    const { runId, visitId } = await openEntryVisit(REVIEW_LINE, { settings });
    await claimDispatch(EAST);

    await store().report(visitId, { outcome: "success" });

    expect(await abortTags(runId)).toEqual([[AGENT_TAG, EAST]]);
  });
}, { needs: ["runs", "definitions"] });

describeOnEachStore("station_run.abort after no cluster claimed the dispatch", (harness) => {
  const { store, openEntryVisit, claimDispatch, failedBack, abortTags } = abortScenarios(harness);

  it.each(ENDINGS)("carries only kind:agent after $ending when the worker cluster-agent claimed", async ({ end }) => {
    const opened = await openEntryVisit();
    await claimDispatch("cluster-agent");

    await end(store(), opened);

    expect(await abortTags(opened.runId)).toEqual([[AGENT_TAG]]);
  });

  it.each(ENDINGS)("carries only kind:agent after $ending when the worker host-7 failed the dispatch back", async ({ end }) => {
    const opened = await openEntryVisit();
    await failedBack("host-7", opened.runId);

    await end(store(), opened);

    expect(await abortTags(opened.runId)).toEqual([[AGENT_TAG]]);
  });

  it("is not posted after a success report when nobody claimed the dispatch", async () => {
    const { runId, visitId } = await openEntryVisit();

    await store().report(visitId, { outcome: "success" });

    expect(await abortTags(runId)).toEqual([]);
  });

  it("carries only kind:agent after a cancel when nobody claimed the dispatch", async () => {
    const { runId } = await openEntryVisit();

    await store().cancel(runId, "no longer needed");

    expect(await abortTags(runId)).toEqual([[AGENT_TAG]]);
  });
}, { needs: ["runs", "definitions"] });
