import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { runMetricsSnapshot } from "./metrics-sql.js";
import type { PgPool, PoolClient } from "./pg.js";
import { describeOnPostgres } from "./pg-test-pool.js";
import { openTestPool } from "./test-database.js";

const NOW = new Date("2026-11-13T15:30:00Z");
const MS_PER_DAY = 86_400_000;
const SEVEN_DAYS = 7;
const SEVEN_DAYS_MS = SEVEN_DAYS * MS_PER_DAY;
const TEN_SECONDS_MS = 10_000;
const HALF_SECOND_MS = 500;
const FIFTY_MS = 50;
const OLD_EVENT_COUNT = 5000;
const RECENT_EVENT_COUNT = 2;

interface TableScanStats {
  seqScan: number;
  seqTupRead: number;
}

async function eventsSeqStats(client: PoolClient): Promise<TableScanStats> {
  await client.query("select pg_stat_force_next_flush(), pg_stat_clear_snapshot()");
  const { rows } = await client.query<{ seqScan: number; seqTupRead: number }>(
    `select coalesce(seq_scan, 0)::int as "seqScan", coalesce(seq_tup_read, 0)::int as "seqTupRead"
       from pg_stat_user_tables
      where relname = 'events'`,
  );

  return rows[0] ?? { seqScan: 0, seqTupRead: 0 };
}

describeOnPostgres("runMetricsSnapshot claim latency", () => {
  let pool: PgPool;

  beforeAll(async () => {
    pool = await openTestPool();
  });

  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    await pool.query("truncate events, assembly_runs, definitions, blobs, station_run_records, clusters, worker_claims, cluster_secret_reports, cluster_repository_secrets, repository_secret_changes restart identity cascade");
  });

  it("reads recent acked claim latencies without sequentially scanning older rows in events", async () => {
    const oldAvailableAt = new Date(NOW.getTime() - SEVEN_DAYS_MS);
    const oldClaimedAt = new Date(oldAvailableAt.getTime() + FIFTY_MS);
    const recentAvailableAt = new Date(NOW.getTime() - TEN_SECONDS_MS);
    const recentClaimedAt = new Date(recentAvailableAt.getTime() + HALF_SECOND_MS);

    await pool.query(
      `insert into events (name, payload, not_before, created_at, claimed_at, acked_at)
       select 'node.work.start', '{}'::jsonb, $1, $1, $2, $2
         from generate_series(1, $3)`,
      [oldAvailableAt, oldClaimedAt, OLD_EVENT_COUNT],
    );
    await pool.query(
      `insert into events (name, payload, not_before, created_at, claimed_at, acked_at)
       values ('node.work.start', '{}'::jsonb, $1, $1, $2, $2),
              ('node.work.start', '{}'::jsonb, $1, $1, $2, $2)`,
      [recentAvailableAt, recentClaimedAt],
    );
    await pool.query("analyze events");

    const client = await pool.connect();

    try {
      const before = await eventsSeqStats(client);
      const { claimLatencies } = await runMetricsSnapshot(client, NOW);
      const after = await eventsSeqStats(client);
      const measuredCount = claimLatencies.reduce((total, series) => total + series.count, 0);

      expect({
        seqScanDelta: after.seqScan - before.seqScan,
        seqTupReadDelta: after.seqTupRead - before.seqTupRead,
        recentMeasured: measuredCount >= RECENT_EVENT_COUNT,
      }).toEqual({
        seqScanDelta: 0,
        seqTupReadDelta: 0,
        recentMeasured: true,
      });
    } finally {
      client.release();
    }
  });
});
