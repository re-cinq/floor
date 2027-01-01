// A visit's own log/turn/llm_call trail (docs/api_sketch.md, "Records"): one append-only, per-kind sequence over station_run_records.

import type { Pool, PoolClient } from "pg";
import { appendWithinCaps, groupByKind } from "./record-caps.js";
import { withTransaction, type Queryable } from "./rows.js";

/** `produced`, `session` and `fallback` are the sink's own notes on a visit still running: what it has uploaded so far, where its conversation was saved, and that the agent CLI failed and the run restarted on its fallback model (its presence means the next end is final). */
export type RecordKind = "log" | "turn" | "llm_call" | "produced" | "session" | "fallback";

export interface RecordInput {
  kind: RecordKind;
  body: unknown;
  occurredAt: Date;
}

export interface StationRunRecord {
  visitId: string;
  kind: RecordKind;
  seq: number;
  body: unknown;
  occurredAt: Date;
}

export interface ListRecordsOptions {
  after?: number;
  limit: number;
}

export interface RecordsPage {
  items: StationRunRecord[];
  nextCursor: number | null;
}

export interface RecordsStoreDeps {
  pool: Pool;
  /** A connection inside someone else's transaction: reads then run on it, in that transaction, rather than on the pool. Appends always open a transaction of their own on the pool. */
  connection?: Queryable;
}

/** A visit's append-only trail of records, whatever holds it. */
export interface RecordTrail {
  append(visitId: string, records: RecordInput[]): Promise<StationRunRecord[]>;
  latest(visitId: string, kind: RecordKind): Promise<StationRunRecord | null>;
  allForVisits(visitIds: string[], kind: RecordKind): Promise<Map<string, StationRunRecord[]>>;
  list(visitId: string, kind: RecordKind, options: ListRecordsOptions): Promise<RecordsPage>;
  pricedCallExists(visitId: string): Promise<boolean>;
  /** Which of these visits pricedCallExists holds for. */
  pricedVisitIds(visitIds: string[]): Promise<Set<string>>;
}

export class RecordsStore implements RecordTrail {
  constructor(private readonly deps: RecordsStoreDeps) {}

  /** Assigns each record the next seq for its own (visitId, kind); one insert per kind, inside one transaction, an advisory lock on the visit serializing concurrent appends. */
  async append(visitId: string, records: RecordInput[]): Promise<StationRunRecord[]> {
    return appendWithinCaps(records, (batch) => this.write(visitId, batch));
  }

  private write(visitId: string, records: RecordInput[]): Promise<StationRunRecord[]> {
    return withTransaction(this.deps.pool, async (client) => {
      await client.query("select pg_advisory_xact_lock(hashtext($1))", [visitId]);
      const appended: StationRunRecord[] = [];

      for (const [kind, group] of groupByKind(records)) {
        appended.push(...(await appendKind(client, visitId, kind, group)));
      }

      return appended;
    });
  }

  private get connection(): Queryable {
    return this.deps.connection ?? this.deps.pool;
  }

  /** The newest record of a kind, or null: what the sink last noted. */
  async latest(visitId: string, kind: RecordKind): Promise<StationRunRecord | null> {
    const { rows } = await this.connection.query(
      `select * from station_run_records where station_run_id = $1 and kind = $2 order by seq desc limit 1`,
      [visitId, kind],
    );

    return rows[0] ? toRecord(rows[0]) : null;
  }

  /** Every record of a kind for each of the visits, in seq order, in one query; a visit with none is absent. */
  async allForVisits(visitIds: string[], kind: RecordKind): Promise<Map<string, StationRunRecord[]>> {
    const { rows } = await this.connection.query(
      `select * from station_run_records where station_run_id = any($1) and kind = $2 order by station_run_id, seq`,
      [visitIds, kind],
    );
    const trails = new Map<string, StationRunRecord[]>();

    for (const record of rows.map(toRecord)) {
      const trail = trails.get(record.visitId) ?? [];

      trail.push(record);
      trails.set(record.visitId, trail);
    }

    return trails;
  }

  async list(visitId: string, kind: RecordKind, options: ListRecordsOptions): Promise<RecordsPage> {
    const { rows } = await this.connection.query(
      `select * from station_run_records where station_run_id = $1 and kind = $2 and seq > $3 order by seq limit $4`,
      [visitId, kind, options.after ?? 0, options.limit],
    );
    const records = rows.map(toRecord);

    return { items: records, nextCursor: records.length === options.limit ? records.at(-1)!.seq : null };
  }

  /** Whether this visit counted a model call that says what it cost: what makes its cost present rather than missing (docs/assembly_run_storage.md, "Costs"). The same reading as `CostsStore.summary`'s own missing-cost count, so the two never disagree. */
  async pricedCallExists(visitId: string): Promise<boolean> {
    const priced = await this.pricedVisitIds([visitId]);

    return priced.has(visitId);
  }

  async pricedVisitIds(visitIds: string[]): Promise<Set<string>> {
    const { rows } = await this.connection.query(
      `select distinct station_run_id as "visitId" from station_run_records
       where station_run_id = any($1::uuid[]) and kind = 'llm_call' and body->>'costUsd' is not null`,
      [visitIds],
    );

    return new Set(rows.map((row: { visitId: string }) => row.visitId));
  }
}

async function appendKind(client: PoolClient, visitId: string, kind: RecordKind, group: RecordInput[]): Promise<StationRunRecord[]> {
  const elements = group.map((record) => ({ body: record.body, occurredAt: record.occurredAt }));

  const { rows } = await client.query(
    `with next as (
       select coalesce(max(seq), 0) as base from station_run_records where station_run_id = $1 and kind = $2
     ), input as (
       select (elem ->> 'occurredAt')::timestamptz as at, elem -> 'body' as body, rn
       from jsonb_array_elements($3::jsonb) with ordinality as listed(elem, rn)
     )
     insert into station_run_records (station_run_id, kind, seq, body, at)
     select $1, $2, next.base + input.rn, input.body, input.at
     from input, next
     returning *`,
    [visitId, kind, JSON.stringify(elements)],
  );

  return rows.map(toRecord);
}

// snake_case mirrors Postgres's own column names verbatim, a third-party shape rather than ours to rename.
/* eslint-disable @typescript-eslint/naming-convention */
interface RecordRow {
  station_run_id: string;
  kind: RecordKind;
  seq: number;
  body: unknown;
  at: Date;
}
/* eslint-enable @typescript-eslint/naming-convention */

function toRecord(row: RecordRow): StationRunRecord {
  return { visitId: row.station_run_id, kind: row.kind, seq: row.seq, body: row.body, occurredAt: row.at };
}
