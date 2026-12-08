// The database the test suites run against: never the one a floor is running on, since every suite truncates its tables between tests.
import postgres from "pg";
import { createPool, migrate } from "./pg.js";

const DEFAULT_TEST_DATABASE_URL = "postgres://postgres:floor@localhost:5433/floor_test";

export function testDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const { FLOOR_TEST_SUITE: suite, FLOOR_TEST_RUN: run, VITEST_POOL_ID: worker } = env;
  const base = baseDatabaseUrl(env);

  if (!suite || !run) return base.toString();
  base.pathname = `${base.pathname}_${suite}_r${run}_w${worker}`;

  return base.toString();
}

/** The databases of runs that are no longer alive, in the order given; names outside the worker pattern are never listed. */
export function staleTestDatabases(names: string[], base: string, isAlive: (pid: number) => boolean): string[] {
  return names.filter((name) => {
    const pid = runPid(name, base);

    return pid !== undefined && !isAlive(pid);
  });
}

/** Vitest globalSetup body: names this run, sweeps the databases of crashed runs, and returns the teardown that drops this run's. */
export async function testDatabasesSetup(suite: string): Promise<() => Promise<void>> {
  process.env.FLOOR_TEST_SUITE = suite;
  process.env.FLOOR_TEST_RUN = String(process.pid);
  const baseUrl = baseDatabaseUrl(process.env);
  const base = baseUrl.pathname.slice(1);

  baseUrl.pathname = "/postgres";
  const admin = new postgres.Client({ connectionString: baseUrl.toString() });

  await admin.connect();

  async function dropAll(chosen: (names: string[]) => string[]): Promise<void> {
    const { rows } = await admin.query<{ datname: string }>(`select datname from pg_database where datname like $1`, [`${base}\\_%`]);

    for (const name of chosen(rows.map((row) => row.datname))) await admin.query(`drop database if exists "${name}" with (force)`);
  }

  await dropAll((names) => staleTestDatabases(names, base, isProcessAlive));

  return async () => {
    try {
      await dropAll((names) => names.filter((name) => runPid(name, base) === process.pid));
    } finally {
      await admin.end();
    }
  };
}

/** A migrated pool on the test database, created on the server first if it is not there yet. */
export async function openTestPool(connectionString: string = testDatabaseUrl()): Promise<postgres.Pool> {
  await createDatabaseIfMissing(connectionString);
  const pool = createPool(connectionString);

  await migrate(pool);

  return pool;
}

// `create database` cannot run inside the database it creates, nor take its name as a parameter; the name is checked against what Postgres allows unquoted before it is put in the statement.
async function createDatabaseIfMissing(connectionString: string): Promise<void> {
  const target = new URL(connectionString);
  const name = target.pathname.slice(1);

  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`"${name}" is not a database name this will create`);
  target.pathname = "/postgres";
  const admin = new postgres.Client({ connectionString: target.toString() });

  await admin.connect();

  try {
    const { rowCount } = await admin.query(`select 1 from pg_database where datname = $1`, [name]);

    if (!rowCount) await admin.query(`create database ${name}`);
  } finally {
    await admin.end();
  }
}

function baseDatabaseUrl(env: NodeJS.ProcessEnv): URL {
  return new URL(env.FLOOR_TEST_DATABASE_URL ?? DEFAULT_TEST_DATABASE_URL);
}

function runPid(name: string, base: string): number | undefined {
  const match = new RegExp(`^${base}_[a-z]+_r(\\d+)_w\\d+$`).exec(name);

  return match ? Number(match[1]) : undefined;
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);

    return true;
  } catch (error) {
    return !(error instanceof Error && "code" in error && error.code === "ESRCH");
  }
}
