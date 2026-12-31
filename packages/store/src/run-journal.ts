// The run journal, read (docs/assembly_run_storage.md, "The run journal"): everything that happened in a run, in one order and under one cursor. Postgres writes it, by trigger; this only reads.
import type { FeedRow, JournalFeed } from "./journal-feed.js";
import type { StationRunRecord } from "./records.js";
import type { RunStore } from "./run-store.js";
import type { Run, Visit } from "./types.js";

interface Entered {
  /** The run's cursor: 1, 2, 3, with no gap. */
  seq: number;
  occurredAt: Date;
}

export type JournalEntry = Entered &
  (
    | { kind: "record"; visit: Visit; record: StationRunRecord }
    | { kind: "visit_opened"; visit: Visit }
    | { kind: "visit_claimed" | "visit_gave_up" | "visit_reported"; visit: Visit }
    | { kind: "run_settled" | "run_reopened"; run: Run }
  );

export interface JournalPage {
  items: JournalEntry[];
  /** Null once the journal has been read to its end. */
  nextCursor: number | null;
}

export interface RunJournalDeps {
  runs: RunStore;
  feed: JournalFeed;
}

interface Read {
  run: Run;
  visits: Map<string, Visit>;
}

export class RunJournal {
  constructor(private readonly deps: RunJournalDeps) {}

  /** Null for a run that does not exist. */
  async since(runId: string, after: number, limit: number): Promise<JournalPage | null> {
    const run = await this.deps.runs.get(runId);

    if (!run) return null;
    const rows = await this.deps.feed.rowsSince(runId, after, limit);
    const read = { run, visits: await this.visitsOf(rows) };
    const entries = rows.flatMap((row) => entryOf(row, read));
    const last = rows.at(-1);

    return { items: entries, nextCursor: last && rows.length === limit ? Number(last.seq) : null };
  }

  private async visitsOf(rows: FeedRow[]): Promise<Map<string, Visit>> {
    const ids = [...new Set(rows.flatMap((row) => row.visit_id ?? []))];
    const visits = await this.deps.runs.visitsByIds(ids);

    return new Map(visits.map((visit) => [visit.id, visit]));
  }
}

// An entry whose visit is gone, which only a deleted run leaves behind, is left out.
function entryOf(row: FeedRow, read: Read): JournalEntry[] {
  const entered = { seq: Number(row.seq), occurredAt: row.at };

  // A run is read as it is now, and may have settled or reopened since the entry was made.
  if (row.kind === "run_settled") return [{ ...entered, kind: "run_settled", run: { ...read.run, ...row.settling } }];

  if (row.kind === "run_reopened") return [{ ...entered, kind: "run_reopened", run: { ...read.run, outcome: null, reason: null, finishedAt: null } }];
  const visit = read.visits.get(row.visit_id ?? "");

  return visit ? [aboutVisit(row, { entered, visit })] : [];
}

function aboutVisit(row: FeedRow, about: { entered: Entered; visit: Visit }): JournalEntry {
  const { entered, visit } = about;

  if (row.kind === "record") return { ...entered, kind: "record", visit, record: recordOf(row, visit.id) };
  // A visit is read as it is now; as it was opened, it had no report and nobody had claimed it.
  if (row.kind === "visit_opened") return { ...entered, kind: "visit_opened", visit: { ...visit, report: null, worker: null } };

  if (row.kind === "visit_claimed" || row.kind === "visit_gave_up") return { ...entered, kind: row.kind, visit };

  return { ...entered, kind: "visit_reported", visit };
}

function recordOf(row: FeedRow, visitId: string): StationRunRecord {
  return { visitId, kind: row.record_kind ?? "log", seq: row.record_seq ?? 0, body: row.record_body, occurredAt: row.record_at ?? row.at };
}
