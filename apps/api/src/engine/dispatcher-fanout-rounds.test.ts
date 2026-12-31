import { describe, expect, it } from "vitest";
import { FAN_STATIONS, fanLine, type LineBody, type Report } from "@floor/store";
import { setupTestServer } from "../test-server.js";
import { DispatcherScene } from "./dispatcher.fixtures.js";

const { deps } = setupTestServer();
const { tickUntilIdle, postedThenHandled } = new DispatcherScene(deps);

const roundedLine: LineBody = fanLine({
  edges: [...fanLine().edges, { from: "merge", to: "split", on: "changes_requested", iterationMax: 3 }],
});

async function startRounded(): Promise<string> {
  await deps().definitions.put("line", "line", roundedLine);
  await deps().definitions.put("station", "splitter", FAN_STATIONS.splitter!);
  await deps().definitions.put("station", "worker", FAN_STATIONS.worker!);
  await deps().definitions.put("station", "merger", { ...FAN_STATIONS.merger!, outcomes: ["success", "changes_requested"] });
  const { run } = await deps().runs.start({ lineId: "line", repo: "r", startItems: {} });

  await tickUntilIdle();

  return run.id;
}

async function reportOn(runId: string, label: string, report: Report): Promise<void> {
  const visits = await deps().runs.visits(runId);
  const target = visits.find((visit) => `${visit.nodeId}#${visit.iteration}.${visit.branch ?? "-"}` === label);

  await postedThenHandled("station_run.reported", { visitId: target!.id, report });
}

describe("Dispatcher: a fan-out round that lists nothing", () => {
  it("gives the second join [] after a first round that produced r1-x and r1-y", async () => {
    const runId = await startRounded();

    await reportOn(runId, "split#1.-", { outcome: "success", produced: { items: `["x","y"]` } });
    await reportOn(runId, "work#1.0", { outcome: "success", produced: { result: "r1-x" } });
    await reportOn(runId, "work#1.1", { outcome: "success", produced: { result: "r1-y" } });
    await reportOn(runId, "merge#1.-", { outcome: "changes_requested" });
    await reportOn(runId, "split#2.-", { outcome: "success", produced: { items: "[]" } });

    const visits = await deps().runs.visits(runId);
    const joins = visits.filter((visit) => visit.nodeId === "merge");

    expect(joins.map(({ brief }) => brief.needs.results)).toEqual([`["r1-x","r1-y"]`, "[]"]);
  });

  it("finishes the run as success when split reports success with no items", async () => {
    const runId = await startRounded();

    await reportOn(runId, "split#1.-", { outcome: "success" });
    const visits = await deps().runs.visits(runId);

    for (const join of visits.filter((visit) => visit.nodeId === "merge")) {
      await postedThenHandled("station_run.reported", { visitId: join.id, report: { outcome: "success" } });
    }

    const run = await deps().runs.get(runId);

    expect({ outcome: run!.outcome, reason: run!.reason, nodes: visits.map((visit) => visit.nodeId) }).toEqual({
      outcome: "success",
      reason: null,
      nodes: ["split", "merge"],
    });
  });
});
