import { expect, it } from "vitest";
import type { RunMetrics } from "./metrics-sql.js";
import { describeOnEachStore, FIXED_NOW, type StoreHarnessWith } from "./store-harness.fixtures.js";
import type { LineBody, LineEdge, StationBody } from "./types.js";

type LoopMetricsStores = StoreHarnessWith<"runs" | "definitions">;

const SECOND_MS = 1000;
const SELF_LOOP_MAX = 2;

const AGENT_STATION: StationBody = {
  kind: "service",
  outcomes: ["success", "failed"],
  needs: [],
  produces: [],
};

function createRunner(harness: LoopMetricsStores) {
  let offsetMs = 0;

  function nextMoment(): Date {
    offsetMs += SECOND_MS;

    return new Date(FIXED_NOW.getTime() + offsetMs);
  }

  function timedRuns() {
    return harness.runs(nextMoment);
  }

  async function seedDefinitions(): Promise<void> {
    await harness.definitions().put("station", "worker", AGENT_STATION);
    await harness.definitions().put(
      "line",
      "build",
      makeLine("implement", ["implement", "validate"], [
        { from: "implement", to: "validate", on: "success" },
        { from: "validate", to: "implement", on: "failed", iterationMax: 1 },
        { from: "validate", to: "done", on: "success" },
      ]),
    );
    await harness.definitions().put(
      "line",
      "repair",
      makeLine("fix", ["fix"], [
        { from: "fix", to: "fix", on: "failed", iterationMax: SELF_LOOP_MAX },
        { from: "fix", to: "done", on: "success" },
      ]),
    );
    await harness.definitions().put(
      "line",
      "unattended",
      makeLine("check", ["check"], [
        { from: "check", to: "check", on: "failed", unattendedMax: 1 },
        { from: "check", to: "done", on: "success" },
      ]),
    );
  }

  async function visitAndReport(runId: string, nodeId: string, iteration: number, outcome: string): Promise<void> {
    const { visit } = await timedRuns().openVisit(runId, nodeId, iteration);

    await timedRuns().report(visit.id, { outcome });
  }

  function now(): Date {
    return new Date(FIXED_NOW.getTime() + offsetMs);
  }

  return { timedRuns, seedDefinitions, visitAndReport, now };
}

describeOnEachStore("RunStore.metrics loop metrics", (harness) => {
  it("counts floor_loop_backs_total for implement -> validate -> implement -> validate and self-loops, leaving out cancelled visits", async () => {
    const { timedRuns, seedDefinitions, visitAndReport, now } = createRunner(harness);

    await seedDefinitions();

    const buildRun = (await timedRuns().start({ lineId: "build", repo: null, startItems: {} })).run.id;
    await visitAndReport(buildRun, "implement", 1, "success");
    await visitAndReport(buildRun, "validate", 1, "failed");
    await visitAndReport(buildRun, "implement", 2, "success");
    await visitAndReport(buildRun, "validate", 2, "success");

    const repairRun = (await timedRuns().start({ lineId: "repair", repo: null, startItems: {} })).run.id;
    await visitAndReport(repairRun, "fix", 1, "failed");
    await visitAndReport(repairRun, "fix", 2, "failed");
    await visitAndReport(repairRun, "fix", SELF_LOOP_MAX + 1, "success");

    const cancelledRun = (await timedRuns().start({ lineId: "build", repo: null, startItems: {} })).run.id;
    await visitAndReport(cancelledRun, "implement", 1, "success");
    await visitAndReport(cancelledRun, "validate", 1, "failed");
    await timedRuns().openVisit(cancelledRun, "implement", 2);
    await timedRuns().cancel(cancelledRun, "stopped");
    await timedRuns().openVisitByHand(cancelledRun, "validate", "ana");

    const snapshot: RunMetrics = await timedRuns().metrics(now());

    expect(snapshot).toMatchObject({
      loopBacks: [
        { labels: { line_id: "build", from_node_id: "implement", to_node_id: "validate" }, count: 1 },
        { labels: { line_id: "build", from_node_id: "validate", to_node_id: "implement" }, count: 1 },
        { labels: { line_id: "repair", from_node_id: "fix", to_node_id: "fix" }, count: SELF_LOOP_MAX },
      ],
    });
  });

  it("leaves out an open revisit that has not reported yet from loopBacks", async () => {
    const { timedRuns, seedDefinitions, visitAndReport, now } = createRunner(harness);

    await seedDefinitions();
    const inFlightRun = (await timedRuns().start({ lineId: "build", repo: null, startItems: {} })).run.id;
    await visitAndReport(inFlightRun, "implement", 1, "success");
    await visitAndReport(inFlightRun, "validate", 1, "failed");
    await timedRuns().openVisit(inFlightRun, "implement", 2);

    expect((await timedRuns().metrics(now())).loopBacks).toEqual([]);
  });

  it("counts floor_loop_limit_hits_total once per run settled as iteration_max, keyed by its last finished visit node", async () => {
    const { timedRuns, seedDefinitions, visitAndReport, now } = createRunner(harness);

    await seedDefinitions();

    const exhaustedRetryRun = (await timedRuns().start({ lineId: "build", repo: null, startItems: {} })).run.id;
    await visitAndReport(exhaustedRetryRun, "implement", 1, "success");
    await visitAndReport(exhaustedRetryRun, "validate", 1, "failed");
    await visitAndReport(exhaustedRetryRun, "implement", 2, "success");
    await visitAndReport(exhaustedRetryRun, "validate", 2, "failed");

    const exhaustedUnattendedRun = (await timedRuns().start({ lineId: "unattended", repo: null, startItems: {} })).run.id;
    await visitAndReport(exhaustedUnattendedRun, "check", 1, "failed");
    await visitAndReport(exhaustedUnattendedRun, "check", 2, "failed");

    const passingRun = (await timedRuns().start({ lineId: "build", repo: null, startItems: {} })).run.id;
    await visitAndReport(passingRun, "implement", 1, "success");
    await visitAndReport(passingRun, "validate", 1, "success");

    const snapshot: RunMetrics = await timedRuns().metrics(now());

    expect(snapshot).toMatchObject({
      loopLimitHits: [
        { labels: { line_id: "build", node_id: "validate" }, count: 1 },
        { labels: { line_id: "unattended", node_id: "check" }, count: 1 },
      ],
    });
  });
}, { needs: ["runs", "definitions"] });

function makeLine(entry: string, stationIds: string[], edges: LineEdge[]): LineBody {
  return {
    entry,
    exit: "done",
    args: {},
    nodes: [...stationIds.map((id) => ({ id, station: "worker" })), { id: "done" }],
    edges,
  };
}
