// What the floor holds of the run, said as the facts of the model.
import type { StationRunRecord, Visit } from "@floor/store";
import type { ReplayedFloor } from "../floor.js";
import { modelOutcome, producedItems, walkEventFacts } from "./walk-facts.js";

export type ModelVisit = { stationRun: [string, string, number] };

const PAGE = { limit: 100 };

const RECORD_TYPES = { turn: "turn", llm_call: "llmCall", log: "log", produced: "produced", fallback: "fallback" } as const;

type RecordedKind = keyof typeof RECORD_TYPES;

const VISIT_STATES: Record<string, string> = { success: "succeeded", failed: "failed" };

export async function factsOf({ runs, records, events }: ReplayedFloor, runId: string, replayed: ModelVisit) {
  const [run, visits] = await Promise.all([runs.get(runId), runs.visits(runId)]);
  const [runName] = replayed.stationRun;
  const named = (visit: Visit): ModelVisit => ({ stationRun: [runName, visit.nodeId, visit.iteration] });
  const recorded = await Promise.all(visits.map(async (visit) => (await recordedTypes(records, visit.id)).map((type) => [named(visit), type])));

  return {
    run: [[runName, "sample", run?.outcome ? { settled: modelOutcome(run.outcome) } : "open"]],
    visit: visits.map((visit) => [named(visit), visit.report ? VISIT_STATES[visit.report.outcome]! : "open"]),
    recordOf: recorded.flat(),
    producedItem: producedItems(visits, named),
    ...(await walkEventFacts(events, visits, runName, named)),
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
