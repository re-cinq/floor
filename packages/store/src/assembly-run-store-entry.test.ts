import { expect, it } from "vitest";
import { Refusal } from "@re-cinq/floor-assembly-lines";
import { runScenarios, type RunPorts } from "./assembly-run-store.fixtures.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";
import type { LineBody, StationBody } from "./types.js";

const PLAN_LINE: LineBody = {
  entry: "draft",
  exit: "done",
  args: {},
  nodes: [
    { id: "draft", station: "plan-draft" },
    { id: "author", station: "plan-author" },
    { id: "write", station: "plan-write" },
    { id: "done" },
  ],
  edges: [
    { from: "draft", to: "author", on: "success" },
    { from: "author", to: "write", on: "success" },
    { from: "author", to: "draft", on: "changes_requested" },
    { from: "write", to: "done", on: "success" },
  ],
};

const SERVICE_STATION: StationBody = { kind: "service", outcomes: ["success"], needs: [], produces: [] };
const AUTHOR_STATION: StationBody = {
  kind: "human",
  outcomes: ["success", "changes_requested"],
  needs: [],
  produces: [],
  route: "/plans",
};

async function seedPlanLine({ definitions }: RunPorts): Promise<void> {
  await definitions().put("line", "plan", PLAN_LINE);
  await definitions().put("station", "plan-draft", SERVICE_STATION);
  await definitions().put("station", "plan-author", AUTHOR_STATION);
  await definitions().put("station", "plan-write", SERVICE_STATION);
}

async function authorAnswers(ports: RunPorts, outcome: string) {
  const { store } = ports;

  await seedPlanLine(ports);
  const { run } = await store().start({ lineId: "plan", repo: "r", startItems: {}, entry: "author" });
  const { visit } = await store().openVisit(run.id, "author", 1);

  await store().report(visit.id, { outcome });

  return { next: await store().next(run.id), run: await store().get(run.id) };
}

describeOnEachStore("a run started at author, a node other than the line's entry draft", (harness) => {
  const ports = runScenarios(harness);

  it("launches write once author reports success, and stays open", async () => {
    const { next, run } = await authorAnswers(ports, "success");

    expect({ next, finishedAt: run?.finishedAt ?? null }).toEqual({
      next: { kind: "launch", nodeId: "write", iteration: 1 },
      finishedAt: null,
    });
  });

  it("launches draft at iteration 1 once author reports changes_requested", async () => {
    const { next } = await authorAnswers(ports, "changes_requested");

    expect(next).toEqual({ kind: "launch", nodeId: "draft", iteration: 1 });
  });
}, { needs: ["runs", "definitions"] });

describeOnEachStore("RunStore.start at a terminal node", (harness) => {
  const ports = runScenarios(harness);

  async function startAt(entry: string): Promise<unknown> {
    await seedPlanLine(ports);

    return ports.store().start({ lineId: "plan", repo: "r", startItems: {}, entry });
  }

  it("refuses the exit, which no visit is ever opened on", async () => {
    await expect(startAt("done")).rejects.toThrow(new Refusal(`line "plan": node "done" ends a run, so a run cannot start there`));
  });
}, { needs: ["runs", "definitions"] });
