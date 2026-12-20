import { expect, it } from "vitest";
import { createPool, type PgPool } from "./pg.js";
import { describeOnPostgres, ensureTestDatabase } from "./pg-test-pool.js";
import { testDatabaseUrl } from "./test-database.js";

const MAX_STATEMENT_TIMEOUT_MS = 30_000;
const PROBE_TIMEOUT_MS = 5_000;
const SHORT_STATEMENT_TIMEOUT_MS = 100;
const QUERY_CANCELED = "57014";

ensureTestDatabase();

async function statementTimeoutOf(pool: PgPool): Promise<{ positive: boolean; withinCallerTimeout: boolean }> {
  try {
    const { rows } = await pool.query<{ ms: string }>(`select setting as ms from pg_settings where name = 'statement_timeout'`);
    const statementTimeoutMs = Number(rows[0]?.ms ?? 0);

    return { positive: statementTimeoutMs > 0, withinCallerTimeout: statementTimeoutMs <= MAX_STATEMENT_TIMEOUT_MS };
  } finally {
    await pool.end();
  }
}

describeOnPostgres("createPool statement timeout", () => {
  it("sets a Postgres statement_timeout no longer than 30 seconds by default", async () => {
    expect(await statementTimeoutOf(createPool(testDatabaseUrl()))).toEqual({ positive: true, withinCallerTimeout: true });
  });

  it("keeps the default statement_timeout when called with other options, as the database probe does", async () => {
    expect(await statementTimeoutOf(createPool(testDatabaseUrl(), { max: 1, connectionTimeoutMillis: PROBE_TIMEOUT_MS }))).toEqual({ positive: true, withinCallerTimeout: true });
  });

  it("turns JIT compilation off on the pool's connections, so a whole-history read is not compiled again on every scrape", async () => {
    const pool = createPool(testDatabaseUrl());

    try {
      const { rows } = await pool.query<{ jit: string }>("show jit");

      expect(rows[0]?.jit).toBe("off");
    } finally {
      await pool.end();
    }
  });

  it("cancels on the database a query that outlasts the pool's statement_timeout instead of letting it run", async () => {
    const pool = createPool(testDatabaseUrl(), { statement_timeout: SHORT_STATEMENT_TIMEOUT_MS });

    try {
      await expect(pool.query("select pg_sleep(2)")).rejects.toMatchObject({ code: QUERY_CANCELED });
    } finally {
      await pool.end();
    }
  });
});
