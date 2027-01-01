// A visit's record trail in memory, for runs with no database: its behaviour mirrors the SQL in records.ts and changes with it.

import { toJsonForm } from "./json-form.js";
import { statesCost } from "./llm-call.js";
import { appendWithinCaps, groupByKind } from "./record-caps.js";
import { ListRecordsOptions, type RecordInput, type RecordKind, type RecordsPage, type RecordTrail, type StationRunRecord } from "./records.js";

export interface MemoryRecordState {
  /** Each visit's kind has its own trail, ordered by seq, like the (station_run_id, kind, seq) lookup in SQL. */
  trails: Map<string, StationRunRecord[]>;
}

export function createMemoryRecordState(): MemoryRecordState {
  return { trails: new Map() };
}

/** The hashes the produced and session records name, and those any record names as storedRef. */
export function blobsNamedByRecords(state: MemoryRecordState): string[] {
  const refs = [...state.trails.values()].flat().flatMap(({ kind, body }) => {
    const { ref, storedRef } = (body ?? {}) as { ref?: string; storedRef?: string };

    return [kind === "produced" || kind === "session" ? ref : undefined, storedRef];
  });

  return refs.filter((hash): hash is string => typeof hash === "string");
}

export function findRecord(state: MemoryRecordState, visitId: string, kind: RecordKind, seq: number | null): StationRunRecord | undefined {
  const trail = state.trails.get(trailKey(visitId, kind));

  return trail?.find((record) => record.seq === seq);
}

export interface MemoryRecordTrailDeps {
  state: MemoryRecordState;
  /** Told of every batch once it is stored, as the trigger on station_run_records is. */
  onAppended: (records: StationRunRecord[]) => void;
}

export class MemoryRecordTrail implements RecordTrail {
  constructor(private readonly deps: MemoryRecordTrailDeps) {}

  /** Copies in on the way to state, copies out on the way back: callers never share an object with the trail. */
  async append(visitId: string, records: RecordInput[]): Promise<StationRunRecord[]> {
    return appendWithinCaps(records, async (batch) => this.write(visitId, batch));
  }

  private write(visitId: string, records: RecordInput[]): StationRunRecord[] {
    const stored: StationRunRecord[] = [];

    for (const [kind, group] of groupByKind(records)) {
      const trail = this.openTrail(visitId, kind);
      const base = trail.at(-1)?.seq ?? 0;
      const added = group.map((record, index): StationRunRecord => ({ visitId, kind, seq: base + index + 1, body: toJsonForm(record.body), occurredAt: new Date(record.occurredAt) }));

      trail.push(...added);
      stored.push(...added);
    }

    this.deps.onAppended(stored);

    return structuredClone(stored);
  }

  async latest(visitId: string, kind: RecordKind): Promise<StationRunRecord | null> {
    const newest = this.trailOf(visitId, kind).at(-1);

    return newest ? structuredClone(newest) : null;
  }

  async allForVisits(visitIds: string[], kind: RecordKind): Promise<Map<string, StationRunRecord[]>> {
    const trails = visitIds.flatMap((visitId): [string, StationRunRecord[]][] => {
      const trail = this.trailOf(visitId, kind);

      return trail.length > 0 ? [[visitId, structuredClone(trail)]] : [];
    });

    return new Map(trails);
  }

  async list(visitId: string, kind: RecordKind, options: ListRecordsOptions): Promise<RecordsPage> {
    const page = this.trailOf(visitId, kind)
      .filter((record) => record.seq > (options.after ?? 0))
      .slice(0, options.limit);

    return { items: structuredClone(page), nextCursor: page.length === options.limit ? page.at(-1)!.seq : null };
  }

  async pricedCallExists(visitId: string): Promise<boolean> {
    return this.trailOf(visitId, "llm_call").some(({ body }) => statesCost(body));
  }

  async pricedVisitIds(visitIds: string[]): Promise<Set<string>> {
    const priced = await Promise.all(visitIds.map(async (visitId) => ((await this.pricedCallExists(visitId)) ? [visitId] : [])));

    return new Set(priced.flat());
  }

  /** The stored trail of a visit's kind, empty when nothing was appended; reads never write state. Not copies, so never hand them out. */
  private trailOf(visitId: string, kind: RecordKind): StationRunRecord[] {
    return this.deps.state.trails.get(trailKey(visitId, kind)) ?? [];
  }

  /** The trail a batch appends to, created on first append. */
  private openTrail(visitId: string, kind: RecordKind): StationRunRecord[] {
    const existing = this.trailOf(visitId, kind);

    if (existing.length > 0) return existing;

    const created: StationRunRecord[] = [];

    this.deps.state.trails.set(trailKey(visitId, kind), created);

    return created;
  }
}

/** The kind comes first and holds no colon, so no visit id can make two pairs share a key. */
function trailKey(visitId: string, kind: RecordKind): string {
  return `${kind}:${visitId}`;
}
