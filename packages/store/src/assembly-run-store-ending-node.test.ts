import { expect, it } from "vitest";
import { Refusal } from "@re-cinq/floor-assembly-lines";
import { runScenarios, type RunScenarios } from "./assembly-run-store.fixtures.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";
import type { LineBody, StationBody } from "./types.js";

const SIGN_OFF_LINE: LineBody = {
  entry: "review",
  exit: "done",
  fail: "abandoned",
  args: {},
  nodes: [{ id: "review", station: "sign-off" }, { id: "done" }, { id: "abandoned" }],
  edges: [
    { from: "review", to: "done", on: "success" },
    { from: "review", to: "abandoned", on: "failed" },
  ],
};

const SIGN_OFF_STATION: StationBody = { kind: "human", outcomes: ["success", "failed"], needs: [], produces: [] };

const ENDING_NODES = ["done", "abandoned"];

async function waitingOnReview({ store, definitions }: RunScenarios): Promise<{ runId: string; visitId: string }> {
  await definitions().put("line", "sign-off", SIGN_OFF_LINE);
  await definitions().put("station", "sign-off", SIGN_OFF_STATION);
  const { run } = await store().start({ lineId: "sign-off", repo: "r", startItems: {} });
  const { visit } = await store().openVisit(run.id, "review", 1);

  return { runId: run.id, visitId: visit.id };
}

async function settledAsSuccess(scenarios: RunScenarios): Promise<string> {
  const { runId, visitId } = await waitingOnReview(scenarios);

  await scenarios.store().report(visitId, { outcome: "success" });

  return runId;
}

async function stateAroundHandStart(scenarios: RunScenarios, runId: string, nodeId: string) {
  const before = await stateOf(scenarios, runId);

  await scenarios.store().openVisitByHand(runId, nodeId, "ana").catch(() => undefined);
  const after = await stateOf(scenarios, runId);

  return { before, after };
}

async function stateOf({ store, events }: RunScenarios, runId: string) {
  const [run, visits, runEvents] = await Promise.all([store().get(runId), store().visits(runId), events().listByRun(runId)]);

  return { run, visits, events: runEvents.map((event) => event.name) };
}

function refusalOf(nodeId: string): Refusal {
  return new Refusal(`node "${nodeId}" ends a run, so it cannot be started by hand`);
}

describeOnEachStore("RunStore.openVisitByHand at a node that ends a run settled as success", (harness) => {
  const scenarios = runScenarios(harness);
  const { store } = scenarios;

  it.each(ENDING_NODES)("refuses %s, naming it as a node that ends a run", async (nodeId) => {
    const runId = await settledAsSuccess(scenarios);

    await expect(store().openVisitByHand(runId, nodeId, "ana")).rejects.toThrow(refusalOf(nodeId));
  });

  it.each(ENDING_NODES)("leaves the run, its visits and its events as they were when %s is refused", async (nodeId) => {
    const runId = await settledAsSuccess(scenarios);

    const { before, after } = await stateAroundHandStart(scenarios, runId, nodeId);

    expect(after).toEqual(before);
  });
}, { needs: ["runs", "definitions"] });

describeOnEachStore("RunStore.openVisitByHand at a node that ends a run waiting on a human review", (harness) => {
  const scenarios = runScenarios(harness);
  const { store } = scenarios;

  it.each(ENDING_NODES)("refuses %s, naming it as a node that ends a run", async (nodeId) => {
    const { runId } = await waitingOnReview(scenarios);

    await expect(store().openVisitByHand(runId, nodeId, "ana")).rejects.toThrow(refusalOf(nodeId));
  });

  it.each(ENDING_NODES)("keeps the run open and its review visit unreported when %s is refused", async (nodeId) => {
    const { runId } = await waitingOnReview(scenarios);

    const { before, after } = await stateAroundHandStart(scenarios, runId, nodeId);

    expect(after).toEqual(before);
  });
}, { needs: ["runs", "definitions"] });
