// The pool lifecycle every store test file shares: open the test database once, close at the end.
import { afterAll, beforeAll, describe } from "vitest";
import type { PgPool } from "./pg.js";
import { openTestPool, testDatabaseUrl, testsOnPostgres } from "./test-database.js";

export const connectionString = testDatabaseUrl();

/** `describe` for suites that connect to Postgres directly; skipped unless FLOOR_TEST_PG=1. */
export const describeOnPostgres: ReturnType<typeof describe.runIf> =describe.runIf(testsOnPostgres());

export function setupTestPool(): () => PgPool {
  let pool: PgPool;

  beforeAll(async () => {
    pool = await openTestPool();
  });

  afterAll(async () => {
    await pool.end();
  });

  return () => pool;
}

export function ensureTestDatabase(): void {
  beforeAll(async () => {
    await (await openTestPool()).end();
  });
}
