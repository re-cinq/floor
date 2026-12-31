import { expect, it } from "vitest";
import { WORKER_EVENT_NAMES } from "@re-cinq/floor-assembly-lines";
import { REVIEW_LINE, runScenarios, startItems } from "./assembly-run-store.fixtures.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";
import type { FloorEvent } from "./events.js";
import type { LineBody, Report } from "./types.js";

const OWN_START_LINE: LineBody = {
  ...REVIEW_LINE,
  nodes: REVIEW_LINE.nodes.map((node) => (node.id === "review" ? { ...node, start: "review.requested" } : node)),
};

function followUpLine(startedOn: string): LineBody {
  return { entry: "done", exit: "done", args: {}, start: { on: [startedOn], args: {} }, nodes: [{ id: "done" }], edges: [] };
}

describeOnEachStore("RunStore.cancel, on the queue of the run", (harness) => {
  const { store, definitions, events, seedReviewLine, openEntryVisit } = runScenarios(harness);

  async function queuedAfterCancel(runId: string, name: string) {
    await store().cancel(runId, "not needed");
    const queued = (await events().listByRun(runId)).find((event) => event.name === name);

    return { name: queued?.name, droppedAt: queued?.droppedAt };
  }

  async function startedRunOn(line: LineBody): Promise<string> {
    await seedReviewLine(line);
    const { run } = await store().start({ lineId: "code-review", repo: "github.com/re-cinq/lore", startItems: startItems() });

    return run.id;
  }

  function claimForFloor(): Promise<FloorEvent[]> {
    return events().claimExcept({ excludedNames: WORKER_EVENT_NAMES, limit: 20, claimedBy: "floor-1" });
  }

  function postReport(visit: { runId: string; visitId: string }, report: Report): Promise<FloorEvent> {
    return events().enqueue({
      name: "station_run.reported",
      payload: { visitId: visit.visitId, report },
      dedupeKey: `station_run.reported:${visit.visitId}`,
      runId: visit.runId,
    });
  }

  async function writeQueuedReports(): Promise<void> {
    const reported = (await claimForFloor()).filter((event) => event.name === "station_run.reported");

    for (const { payload } of reported) {
      const { visitId, report } = payload as { visitId: string; report: Report };

      await store().report(visitId, report);
    }
  }

  it("drops a queued station_run.dispatch", async () => {
    const { runId } = await openEntryVisit();

    expect(await queuedAfterCancel(runId, "station_run.dispatch")).toEqual({ name: "station_run.dispatch", droppedAt: expect.any(Date) });
  });

  it("drops a queued node.review.start", async () => {
    const runId = await startedRunOn(REVIEW_LINE);

    expect(await queuedAfterCancel(runId, "node.review.start")).toEqual({ name: "node.review.start", droppedAt: expect.any(Date) });
  });

  it("drops a queued node start the line names review.requested", async () => {
    const runId = await startedRunOn(OWN_START_LINE);

    expect(await queuedAfterCancel(runId, "review.requested")).toEqual({ name: "review.requested", droppedAt: expect.any(Date) });
  });

  it("drops a pr.labeled event posted with the run's id", async () => {
    const runId = await startedRunOn(REVIEW_LINE);

    await events().enqueue({ name: "pr.labeled", payload: { label: "ready" }, runId });

    expect(await queuedAfterCancel(runId, "pr.labeled")).toEqual({ name: "pr.labeled", droppedAt: expect.any(Date) });
  });

  it("leaves a pr.labeled event of the run that floor-1 has claimed", async () => {
    const runId = await startedRunOn(REVIEW_LINE);

    await events().enqueue({ name: "pr.labeled", payload: { label: "ready" }, runId });
    await claimForFloor();

    expect(await queuedAfterCancel(runId, "pr.labeled")).toEqual({ name: "pr.labeled", droppedAt: null });
  });

  it("writes a queued success report on its visit, leaving the run cancelled and retrospective unstarted", async () => {
    const opened = await openEntryVisit();

    await postReport(opened, { outcome: "success" });
    await store().cancel(opened.runId, "not needed");
    await writeQueuedReports();
    const [visit, run, queued] = await Promise.all([store().visit(opened.visitId), store().get(opened.runId), events().listByRun(opened.runId)]);

    expect({ report: visit!.report, outcome: run!.outcome, started: queued.filter((event) => event.name === "node.retrospective.start") }).toEqual({
      report: { outcome: "success" },
      outcome: "cancelled",
      started: [],
    });
  });

  it("writes the first success report when a failed one is reposted under its dedupe key after the cancel", async () => {
    const opened = await openEntryVisit();

    await postReport(opened, { outcome: "success" });
    await store().cancel(opened.runId, "not needed");
    await postReport(opened, { outcome: "failed", error: "reposted" });
    await writeQueuedReports();
    const visit = await store().visit(opened.visitId);

    expect(visit!.report).toEqual({ outcome: "success" });
  });

  it("still hands the worker the abort of a visit reported before the cancel", async () => {
    const { runId, visitId } = await openEntryVisit();

    await events().claim({ names: ["station_run.dispatch"], tags: ["kind:agent"], limit: 1, claimedBy: "cluster-agent" });
    await store().report(visitId, { outcome: "success" });
    await store().cancel(runId, "not needed");
    const claimed = await events().claim({ names: ["station_run.abort"], tags: ["kind:agent"], limit: 10, claimedBy: "cluster-agent" });

    expect(claimed.map((event) => event.payload)).toEqual([{ visitId }]);
  });

  it.each(["internal.run.started", "internal.cost.missing"])("starts the line waiting on %s queued at the cancel", async (name) => {
    await definitions().put("line", "follow-up", followUpLine(name));
    const { runId, visitId } = await openEntryVisit();

    await store().report(visitId, { outcome: "success" });
    await store().cancel(runId, "not needed");

    for (const event of await claimForFloor()) {
      await harness.outside().startLines({ name: event.name, payload: event.payload as Record<string, unknown> });
    }

    const followUps = await store().list({ lineId: "follow-up" }, { limit: 10 });

    expect(followUps.items.map(({ lineId }) => lineId)).toEqual(["follow-up"]);
  });

  it("queues one abort, for the open second review and none for the failed first", async () => {
    const { runId, visitId } = await openEntryVisit();

    await store().report(visitId, { outcome: "failed", error: "boom" });
    const { visit } = await store().openVisit(runId, "review", 2);

    await store().cancel(runId, "not needed");
    const aborts = (await events().listByRun(runId)).filter((event) => event.name === "station_run.abort");

    expect(aborts.map(({ payload, droppedAt }) => ({ payload, droppedAt }))).toEqual([{ payload: { visitId: visit.id }, droppedAt: null }]);
  });
}, { needs: ["runs", "definitions", "outside"] });
