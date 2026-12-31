// The fanned line of specs/fan-out as the catalog holds it, and a run of it brought to the open visit of its source by the store's own reports.
import type { DefinitionCatalog } from "../../packages/store/src/definitions.js";
import type { OpenVisitResult, RunStore } from "../../packages/store/src/run-store.js";
import type { LineBody, Report, StationBody } from "../../packages/store/src/types.js";

export const PREP = "fanPrep";
export const SOURCE = "fanSource";
export const BODY = "fanBody";
export const JOIN = "fanJoin";
export const LINE_ID = "fanned";
export const START_EVENTS = [PREP, SOURCE, BODY, JOIN].map((node) => `node.${node}.start`);

export const LINE: LineBody = {
  entry: PREP,
  exit: "done",
  fail: "failed",
  args: {},
  nodes: [
    { id: PREP, station: PREP },
    { id: SOURCE, station: SOURCE, fanout: { over: "sections", to: BODY } },
    { id: BODY, station: BODY },
    { id: JOIN, station: JOIN },
    { id: "done" },
    { id: "failed" },
  ],
  // The model's iteration_max of the retry is 1; it is wide here so that a run can reach the ceiling by retrying, and no replayed step retries.
  edges: [
    { from: PREP, to: SOURCE, on: "success" },
    { from: PREP, to: PREP, on: "failed", iterationMax: 200 },
    { from: SOURCE, to: BODY, on: "success" },
    { from: SOURCE, to: "failed", on: "failed" },
    { from: BODY, to: JOIN, on: "success" },
    { from: BODY, to: "failed", on: "failed" },
    { from: JOIN, to: "done", on: "success" },
    { from: JOIN, to: "failed", on: "failed" },
  ],
};

const STATIONS: Record<string, StationBody> = {
  [PREP]: { kind: "service", outcomes: ["success", "failed"], needs: [], produces: [] },
  [SOURCE]: { kind: "service", outcomes: ["success", "failed"], needs: [], produces: [{ name: "sections", kind: "value" }] },
  [BODY]: { kind: "service", outcomes: ["success", "failed"], needs: [{ name: "item", kind: "value" }], produces: [{ name: "summary", kind: "value" }] },
  [JOIN]: { kind: "service", outcomes: ["success", "failed"], needs: [{ name: "summaries", kind: "value", collect: "summary" }], produces: [] },
};

export interface FloorStores {
  runs: () => RunStore;
  definitions: () => DefinitionCatalog;
}

/** Which open visit of the source a replay starts from: the first one the walk opens at that iteration, or one a person opened by hand after a first round of two branches. */
export interface SourceStart {
  iteration: number;
  afterRound: boolean;
}

/** A run brought to that visit of its source; answers the run's id. */
export async function runAtSource(floor: FloorStores, { iteration, afterRound }: SourceStart): Promise<string> {
  await Promise.all([
    floor.definitions().put("line", LINE_ID, LINE),
    ...Object.entries(STATIONS).map(([id, body]) => floor.definitions().put("station", id, body)),
  ]);
  const { run } = await floor.runs().start({ lineId: LINE_ID, repo: null, startItems: {} });
  await (afterRound ? runAfterRound(floor.runs(), run.id) : runAfterRetries(floor.runs(), run.id, iteration));

  return run.id;
}

/** The source has the given iteration because the first node failed every time before the one that succeeded. */
async function runAfterRetries(runs: RunStore, runId: string, iteration: number): Promise<void> {
  const prepared: Report[] = Array.from({ length: iteration === 1 ? 0 : iteration }, (unused, index) => ({ outcome: index === iteration - 1 ? "success" : "failed" }));

  for (const [index, report] of prepared.entries()) {
    await reportOn(runs, await runs.openVisit(runId, PREP, index + 1), report);
  }

  await runs.openVisit(runId, SOURCE, iteration);
}

/** Both branches of a first round produced a summary, and a person then cancelled the run at its join and started the source by hand, which closed the join. */
async function runAfterRound(runs: RunStore, runId: string): Promise<void> {
  await reportOn(runs, await runs.openVisit(runId, SOURCE, 1), { outcome: "success", produced: { sections: JSON.stringify(["entry-1", "entry-2"]) } });

  for (const branch of [0, 1]) await reportOn(runs, await runs.openVisit(runId, BODY, 1, branch), { outcome: "success", produced: { summary: `1 ${branch + 1}` } });

  await runs.openVisit(runId, JOIN, 1);
  await runs.cancel(runId, "a person cancelled the run");
  await runs.openVisitByHand(runId, SOURCE, "a-person");
}

async function reportOn(runs: RunStore, { visit }: OpenVisitResult, report: Report): Promise<void> {
  await runs.report(visit.id, report);
}
