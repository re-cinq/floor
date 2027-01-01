// What both replays of this folder stand on: the lines of the models as the catalog holds them, the floor's own loop over the stores, and what the stores hold of the one run said as the facts of the models.
import { OutsideEvents, SchedulesStore } from "@floor/store";
import { Dispatcher } from "../../apps/api/src/engine/dispatcher.js";
import { FIXED_NOW, type StoreHarnessWith } from "../../packages/store/src/store-harness.fixtures.js";
import type { LineBody, Run, StationBody, Visit } from "../../packages/store/src/types.js";

export type Harness = StoreHarnessWith<"runs" | "definitions" | "clusters">;

export const RUN = "one";
export const REPO = "github.com/re-cinq/floor";
export const PERSON = "ana";

const OUTCOMES = ["success", "failed"];

const STATIONS: Record<string, StationBody> = {
  first: { kind: "agent", agentDefinition: "drafter", outcomes: OUTCOMES, needs: [], produces: [{ name: "draft", kind: "value" }] },
  second: { kind: "service", outcomes: OUTCOMES, needs: [{ name: "draft", kind: "value" }], produces: [] },
  reviewer: { kind: "human", outcomes: OUTCOMES, needs: [], produces: [] },
};

const AGENT = { settings: { prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 } };

export const LEFT_OUT = {
  facts: { unattendedVisits: "no store keeps this count of a walk, which derives it from the visits each time it is asked; ../fan-out/fan-out.replay.test.ts replays runs near the ceiling of 200 that it feeds" },
};

export async function putLines(harness: Harness, lines: Record<string, LineBody>): Promise<void> {
  const definitions = harness.definitions();

  await definitions.put("agent_definition", "drafter", AGENT);
  await Promise.all(Object.entries(STATIONS).map(([name, body]) => definitions.put("station", name, body)));
  await Promise.all(Object.entries(lines).map(([name, body]) => definitions.put("line", name, body)));
}

export async function runLoop(harness: Harness): Promise<void> {
  const [runs, events, definitions] = [harness.runs(), harness.events(), harness.definitions()];
  const outside = new OutsideEvents({ runs, events, definitions });
  const schedules = new SchedulesStore({ definitions, events, now: () => FIXED_NOW });
  const loop = new Dispatcher({ runs, events, outside, schedules, clusters: harness.clusters(), claimedBy: "floor" });

  while ((await loop.tick()) > 0);
}

export async function openVisitAt(harness: Pick<Harness, "runs">, runId: string, nodeId: string): Promise<Visit | undefined> {
  const visits = await harness.runs().visits(runId);

  return visits.find((visit) => visit.nodeId === nodeId && visit.report === null);
}

export async function reportOnOpenRun(harness: Harness, runId: string, nodeId: string, outcome: string): Promise<void> {
  const [run, visit] = await Promise.all([harness.runs().get(runId), openVisitAt(harness, runId, nodeId)]);

  if (run?.finishedAt || !visit) return;
  const produced: Record<string, string> = nodeId === "first" && outcome === "success" ? { draft: "text" } : {};

  await harness.runs().report(visit.id, { outcome, produced });
  await runLoop(harness);
}

export const callOf = ({ nodeId, iteration }: Visit) => ({ stationRun: [RUN, nodeId, iteration] });

export const stateOf = ({ outcome }: Run) => (outcome === null ? "open" : { settled: outcome === "iteration_max" ? "iterationMax" : outcome });

const STANDINGS: Record<string, string> = { success: "succeeded", failed: "failed", cancelled: "cancelled" };

const standingOf = ({ report }: Visit) => (report === null ? "open" : STANDINGS[report.outcome]);

const producedDraft = ({ report }: Visit) => "draft" in (report?.produced ?? {});

export async function walkFacts(harness: Pick<Harness, "runs">, runId: string | undefined) {
  const run = runId ? await harness.runs().get(runId) : null;
  const visits = runId ? await harness.runs().visits(runId) : [];

  return {
    run: run ? [[RUN, run.lineId, stateOf(run)]] : [],
    visit: visits.map((visit) => [callOf(visit), standingOf(visit)]),
    producedItem: visits.filter(producedDraft).map((visit) => [callOf(visit), "draft"]),
    openedByHand: visits.filter((visit) => visit.requestedBy === PERSON).map(callOf),
  };
}
