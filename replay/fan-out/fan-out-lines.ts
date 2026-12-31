// The fanned line of specs/fan-out as the catalog holds it, and a run of it brought to the open visit of its source by the store's own reports.
import type { DefinitionCatalog } from "../../packages/store/src/definitions.js";
import type { RunStore } from "../../packages/store/src/run-store.js";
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

/** A run whose source visit has the given iteration, because its first node failed every time before the one that succeeded; answers the run's id. */
export async function runAtSource(floor: FloorStores, iteration: number): Promise<string> {
  await Promise.all([
    floor.definitions().put("line", LINE_ID, LINE),
    ...Object.entries(STATIONS).map(([id, body]) => floor.definitions().put("station", id, body)),
  ]);
  const { run } = await floor.runs().start({ lineId: LINE_ID, repo: null, startItems: {} });
  const prepared: Report[] = Array.from({ length: iteration === 1 ? 0 : iteration }, (unused, index) => ({ outcome: index === iteration - 1 ? "success" : "failed" }));

  for (const [index, report] of prepared.entries()) {
    const { visit } = await floor.runs().openVisit(run.id, PREP, index + 1);

    await floor.runs().report(visit.id, report);
  }

  await floor.runs().openVisit(run.id, SOURCE, iteration);

  return run.id;
}
