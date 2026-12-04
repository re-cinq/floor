// A visit's record trail in memory, for runs with no database: its behaviour mirrors the SQL in records.ts and changes with it.

import { enforceBodySize, groupByKind } from "./record-caps.js";
import { ListRecordsOptions, type RecordInput, type RecordKind, type RecordsPage, type RecordTrail, type StationRunRecord } from "./records.js";

export interface MemoryRecordState {
  records: StationRunRecord[];
}

export function createMemoryRecordState(): MemoryRecordState {
  return { records: [] };
}

export interface MemoryRecordTrailDeps {
  state: MemoryRecordState;
}

export class MemoryRecordTrail implements RecordTrail {
  constructor(private readonly deps: MemoryRecordTrailDeps) {}

  /** Copies in on the way to state, copies out on the way back: callers never share an object with the trail. */
  async append(visitId: string, records: RecordInput[]): Promise<StationRunRecord[]> {
    for (const record of records) enforceBodySize(record.body);

    const stored: StationRunRecord[] = [];

    for (const [kind, group] of groupByKind(records)) {
      const base = this.lastSeq(visitId, kind);

      group.forEach((record, index) => stored.push({ visitId, kind, seq: base + index + 1, body: toJsonForm(record.body), occurredAt: new Date(record.occurredAt) }));
    }

    this.deps.state.records.push(...stored);

    return structuredClone(stored);
  }

  async latest(visitId: string, kind: RecordKind): Promise<StationRunRecord | null> {
    const newest = this.ofKind(visitId, kind).at(-1);

    return newest ? structuredClone(newest) : null;
  }

  async list(visitId: string, kind: RecordKind, options: ListRecordsOptions): Promise<RecordsPage> {
    const page = this.ofKind(visitId, kind)
      .filter((record) => record.seq > (options.after ?? 0))
      .slice(0, options.limit);

    return { items: structuredClone(page), nextCursor: page.length === options.limit ? page.at(-1)!.seq : null };
  }

  /** The stored records of a visit's kind, ordered by seq (appended in order, so already sorted); not copies, so never hand them out. */
  private ofKind(visitId: string, kind: RecordKind): StationRunRecord[] {
    return this.deps.state.records.filter((record) => record.visitId === visitId && record.kind === kind);
  }

  private lastSeq(visitId: string, kind: RecordKind): number {
    return this.ofKind(visitId, kind).at(-1)?.seq ?? 0;
  }
}

/** Postgres keeps bodies as jsonb, so they come back in JSON form: no undefined, Dates as strings. */
function toJsonForm(body: unknown): unknown {
  return JSON.parse(JSON.stringify(body));
}
