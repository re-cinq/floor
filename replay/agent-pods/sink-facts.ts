// What the stores hold of the visit, said as the facts of the model.
import type { MemoryStores } from "../../packages/store/src/memory-stores.js";
import type { StationRunRecord } from "../../packages/store/src/records.js";
import { walkEventFacts } from "./walk-facts.js";

export type ModelVisit = Record<string, unknown>;

const PAGE = { limit: 100 };

const RECORD_TYPES = { turn: "turn", llm_call: "llmCall", log: "log", produced: "produced" } as const;

interface RecordBody {
  kind?: string;
  sha256?: string;
  ref?: string;
  storedRef?: string;
}

const bodyOf = (record: StationRunRecord) => (record.body ?? {}) as RecordBody;

export async function factsOf(stores: MemoryStores, visitId: string, visit: ModelVisit) {
  const [stored, records] = await Promise.all([stores.runs().visit(visitId), recordsOf(stores, visitId)]);

  const visits = await stores.runs().visits(stored!.runId);

  const { visitDispatch } = await walkEventFacts(stores.events(), visits, "one", () => visit);

  return {
    visitDispatch,
    visit: [[visit, stored?.report ? stored.report.outcome : "open"]],
    recordOf: records.map((record) => [visit, RECORD_TYPES[record.kind as keyof typeof RECORD_TYPES]]),
    sinkFileDropped: droppedFiles(records).map(() => visit),
    sinkResultStored: (await storedResults(stores, records)).map(() => visit),
  };
}

async function recordsOf(stores: MemoryStores, visitId: string): Promise<StationRunRecord[]> {
  const kinds = Object.keys(RECORD_TYPES) as (keyof typeof RECORD_TYPES)[];
  const pages = await Promise.all(kinds.map((kind) => stores.records().list(visitId, kind, PAGE)));

  return pages.flatMap((page) => page.items);
}

// Every file event leaves a log record; it was dropped when no produced record names its blob.
const isFileEvent = (record: StationRunRecord) => record.kind === "log" && bodyOf(record).kind === "file";

function droppedFiles(records: StationRunRecord[]): StationRunRecord[] {
  const produced = new Set(records.filter((record) => record.kind === "produced").map((record) => bodyOf(record).ref));

  return records.filter((record) => isFileEvent(record) && !produced.has(`sha256-${bodyOf(record).sha256}`));
}

async function storedResults(stores: MemoryStores, records: StationRunRecord[]): Promise<unknown[]> {
  const refs = records.filter((record) => record.kind === "llm_call").flatMap((record) => bodyOf(record).storedRef ?? []);
  const blobs = await Promise.all(refs.map((ref) => stores.blobs().get(ref)));

  return blobs.filter((blob) => blob !== null);
}
