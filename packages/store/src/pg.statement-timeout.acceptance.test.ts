import { expect, it } from "vitest";
import { createPool } from "./pg.js";
import { describeOnPostgres, ensureTestDatabase } from "./pg-test-pool.js";
import { testDatabaseUrl } from "./test-database.js";

const MAX_STATEMENT_TIMEOUT_MS = 30_000;

ensureTestDatabase();

describeOnPostgres("createPool statement timeout", () => {
  it("sets a Postgres statement_timeout no longer than 30 seconds by default", async () => {
    const pool = createPool(testDatabaseUrl());

    try {
      const { rows } = await pool.query<{ ms: string }>(`select setting as ms from pg_settings where name = 'statement_timeout'`);
      const statementTimeoutMs = Number(rows[0]?.ms ?? 0);

      expect({
        positive: statementTimeoutMs > 0,
        withinCallerTimeout: statementTimeoutMs <= MAX_STATEMENT_TIMEOUT_MS,
      }).toEqual({
        positive: true,
        withinCallerTimeout: true,
      });
    } finally {
      await pool.end();
    }
  });
});
