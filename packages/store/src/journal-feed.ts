// The rows of a run's journal, as the store keeps them: the port the run journal reads, Postgres answering with one query.

import type { Pool } from "pg";
import type { RecordKind } from "./records.js";
import type { SettledFields } from "./run-settling.js";

// snake_case mirrors Postgres's own column names verbatim, a third-party shape rather than ours to rename.
/* eslint-disable @typescript-eslint/naming-convention */
export interface FeedRow {
  seq: string;
  kind: "record" | "visit_opened" | "visit_claimed" | "visit_gave_up" | "visit_reported" | "run_settled" | "run_reopened";
  visit_id: string | null;
  record_kind: RecordKind | null;
  record_seq: number | null;
  at: Date;
  record_body: unknown;
  record_at: Date | null;
  /** How the run settled, on a run_settled row; null on the rows of an older floor. */
  settling: SettledFields | null;
}
/* eslint-enable @typescript-eslint/naming-convention */

export interface JournalFeed {
  /** The run's journal rows after this cursor, oldest first, at most `limit`; a record row carries its record's body and time. */
  rowsSince(runId: string, after: number, limit: number): Promise<FeedRow[]>;
}

export class PgJournalFeed implements JournalFeed {
  constructor(private readonly pool: Pool) {}

  async rowsSince(runId: string, after: number, limit: number): Promise<FeedRow[]> {
    const { rows } = await this.pool.query(
      `select feed.seq, feed.kind, feed.visit_id, feed.record_kind, feed.record_seq, feed.at, record.body as record_body, record.at as record_at, feed.settling
       from run_feed feed
       left join station_run_records record
         on record.station_run_id = feed.visit_id and record.kind = feed.record_kind and record.seq = feed.record_seq
       where feed.run_id = $1 and feed.seq > $2
       order by feed.seq
       limit $3`,
      [runId, after, limit],
    );

    return (rows as FeedRow[]).map((row) => ({ ...row, settling: row.settling && revived(row.settling) }));
  }
}

// jsonb keeps the finishing time as text.
function revived(settling: SettledFields): SettledFields {
  return { ...settling, finishedAt: new Date(settling.finishedAt!) };
}
