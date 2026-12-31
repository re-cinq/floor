// What the floor holds of the run, said as the facts of the model. Left out: the Agent resource and the catalog answers are a cluster's, the walk's counts are derived and stored nowhere, and the dispatch, the run events and the produced items are those of parts of the model no fallback rule changes or starts with.
import type { StationRunRecord, Visit } from "@floor/store";
import type { ReplayedFloor } from "../floor.js";

export type ModelVisit = { stationRun: [string, string, number] };

const PAGE = { limit: 100 };

const RECORD_TYPES = { turn: "turn", llm_call: "llmCall", log: "log", produced: "produced", fallback: "fallback" } as const;

type RecordedKind = keyof typeof RECORD_TYPES;

const VISIT_STATES: Record<string, string> = { success: "succeeded", failed: "failed" };

export async function factsOf({ runs, records }: ReplayedFloor, runId: string, replayed: ModelVisit) {
  const [run, visits] = await Promise.all([runs.get(runId), runs.visits(runId)]);
  const [runName] = replayed.stationRun;
  const named = (visit: Visit): ModelVisit => ({ stationRun: [runName, visit.nodeId, visit.iteration] });
  const recorded = await Promise.all(visits.map(async (visit) => (await recordedTypes(records, visit.id)).map((type) => [named(visit), type])));

  return {
    run: [[runName, "sample", run?.outcome ? { settled: run.outcome } : "open"]],
    visit: visits.map((visit) => [named(visit), visit.report ? VISIT_STATES[visit.report.outcome]! : "open"]),
    recordOf: recorded.flat(),
  };
}

async function recordedTypes(records: ReplayedFloor["records"], visitId: string): Promise<string[]> {
  const kinds = Object.keys(RECORD_TYPES) as RecordedKind[];
  const pages = await Promise.all(kinds.map((kind) => records.list(visitId, kind, PAGE)));
  const modelled = pages.flatMap((page) => page.items).filter((record) => !isFailedEnd(record));

  return modelled.map((record) => RECORD_TYPES[record.kind as RecordedKind]);
}

// The sink logs the body of every end, and no rule of the model adds a record for one.
function isFailedEnd(record: StationRunRecord): boolean {
  const body = record.body as { kind?: string; status?: string } | null;

  return record.kind === "log" && body?.kind === "lifecycle" && body.status === "failed";
}
