// The in-memory twin of PgJournalFeed, and the journal it reads: the stores append at the moments the triggers of migrations 0002 and 0005 fire.

import type { FeedRow, JournalFeed } from "./journal-feed.js";
import { findRecord, type MemoryRecordState } from "./memory-records.js";
import type { RecordKind, StationRunRecord } from "./records.js";
import type { SettledFields } from "./run-settling.js";

/** One row of run_feed; the record's body stays in the record trail, as SQL joins it in on read. */
export interface JournalRow {
  seq: number;
  kind: FeedRow["kind"];
  visitId: string | null;
  recordKind: RecordKind | null;
  recordSeq: number | null;
  enteredAt: Date;
  settling?: SettledFields;
}

export interface MemoryJournalState {
  /** Each run's rows, numbered 1, 2, 3 with no gap, in the order they were appended. */
  rowsByRun: Record<string, JournalRow[]>;
}

export function createMemoryJournalState(): MemoryJournalState {
  return { rowsByRun: {} };
}

export type EnteredListener = (runId: string, kind: string) => void;

/** When a row is entered, and who is told of it. */
export interface Entering {
  enteredAt: Date;
  onEntered: EnteredListener;
}

export type JournalEvent = Pick<JournalRow, "kind"> & Partial<Pick<JournalRow, "visitId" | "recordKind" | "recordSeq" | "settling">>;

/** floor_run_feed_append: the next number of the run's own count. */
export function appendToJournal(state: MemoryJournalState, runId: string, event: JournalEvent, { enteredAt, onEntered }: Entering): void {
  const rows = (state.rowsByRun[runId] ??= []);

  rows.push({ visitId: null, recordKind: null, recordSeq: null, ...event, seq: rows.length + 1, enteredAt });
  onEntered(runId, event.kind);
}

/** The trigger on station_run_records: a record of a visit nobody opened belongs to no run, and a session record is the sink's own note. */
export function appendRecordsToJournal(state: MemoryJournalState, runOfVisit: (visitId: string) => string | undefined, records: { visitId: string; kind: RecordKind; seq: number }[], entering: Entering): void {
  for (const { visitId, kind, seq } of records) {
    const runId = runOfVisit(visitId);

    if (runId === undefined || kind === "session") continue;
    appendToJournal(state, runId, { kind: "record", visitId, recordKind: kind, recordSeq: seq }, entering);
  }
}

export interface MemoryJournalFeedDeps {
  journal: MemoryJournalState;
  records: MemoryRecordState;
}

export class MemoryJournalFeed implements JournalFeed {
  constructor(private readonly deps: MemoryJournalFeedDeps) {}

  async rowsSince(runId: string, after: number, limit: number): Promise<FeedRow[]> {
    const rows = (this.deps.journal.rowsByRun[runId] ?? []).filter((row) => row.seq > after).slice(0, limit);

    return rows.map((row) => this.feedRowOf(row));
  }

  private feedRowOf(row: JournalRow): FeedRow {
    const record = this.recordOf(row);

    return {
      seq: String(row.seq),
      kind: row.kind,
      visit_id: row.visitId,
      record_kind: row.recordKind,
      record_seq: row.recordSeq,
      // eslint-disable-next-line id-length -- the column's own name, in FeedRow
      at: row.enteredAt,
      record_body: structuredClone(record?.body ?? null),
      record_at: record?.occurredAt ?? null,
      settling: structuredClone(row.settling ?? null),
    };
  }

  private recordOf({ visitId, recordKind, recordSeq }: JournalRow): StationRunRecord | undefined {
    return recordKind === null || visitId === null ? undefined : findRecord(this.deps.records, visitId, recordKind, recordSeq);
  }
}
