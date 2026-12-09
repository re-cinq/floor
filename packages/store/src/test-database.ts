// The database the test suites run against: never the one a floor is running on, since every suite truncates its tables between tests.
import { createHash } from "node:crypto";
import { hostname } from "node:os";
import { enforce } from "@re-cinq/floor-assembly-lines";
import postgres from "pg";
import { createPool, migrate } from "./pg.js";

const HOST_HASH_LENGTH = 8;
const SUITE_PATTERN = "[a-z]+";
const DEFAULT_TEST_DATABASE_URL = "postgres://postgres:floor@localhost:5433/floor_test";

/** Whether the suites that need Postgres run: only when FLOOR_TEST_PG=1, so a plain test run never contacts a database. */
export function testsOnPostgres(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.FLOOR_TEST_PG === "1";
}

export function testDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const { FLOOR_TEST_SUITE: suite, FLOOR_TEST_RUN: run, FLOOR_TEST_HOST: host, VITEST_POOL_ID: worker } = env;
  const base = baseDatabaseUrl(env);
  const parts = [suite, run, host, worker];

  if (!parts.every(Boolean)) return base.toString();
  base.pathname = `${base.pathname}_${suite}_h${host}_r${run}_w${worker}`;

  return base.toString();
}

/** The databases of this host's runs that are no longer alive, in the order given; names outside the worker pattern are never listed. */
export function staleTestDatabases(names: string[], base: string, host: string, isAlive: (pid: number) => boolean): string[] {
  return names.filter((name) => {
    const pid = runPid(name, base, host);

    return pid !== undefined && !isAlive(pid);
  });
}

/** Vitest globalSetup body: names this run, sweeps the databases of crashed runs on this host, and returns the teardown that drops this run's. */
export async function testDatabasesSetup(suite: string): Promise<() => Promise<void>> {
  enforce(new RegExp(`^${SUITE_PATTERN}$`).test(suite), `the test suite "${suite}" is not lowercase letters only, so its databases could never be dropped`);
  const host = thisHostHash();

  process.env.FLOOR_TEST_SUITE = suite;
  process.env.FLOOR_TEST_HOST = host;
  process.env.FLOOR_TEST_RUN = String(process.pid);
  const base = baseDatabaseUrl(process.env).pathname.slice(1);

  await dropMatching((names) => staleTestDatabases(names, base, host, isProcessAlive), base);

  return () => dropMatching((names) => names.filter((name) => runPid(name, base, host) === process.pid), base);
}

export function thisHostHash(): string {
  return createHash("sha256").update(hostname()).digest("hex").slice(0, HOST_HASH_LENGTH);
}

/** A migrated pool on the test database, created on the server first if it is not there yet. */
export async function openTestPool(connectionString: string = testDatabaseUrl()): Promise<postgres.Pool> {
  await createDatabaseIfMissing(connectionString);
  const pool = createPool(connectionString);

  await migrate(pool).catch(async (error: unknown) => {
    await pool.end();
    throw error;
  });

  return pool;
}

// `create database` cannot run inside the database it creates, nor take its name as a parameter; the name is checked against what Postgres allows unquoted before it is put in the statement.
async function createDatabaseIfMissing(connectionString: string): Promise<void> {
  const target = new URL(connectionString);
  const name = target.pathname.slice(1);

  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`"${name}" is not a database name this will create`);

  await withAdmin(target, async (admin) => {
    const { rowCount } = await admin.query(`select 1 from pg_database where datname = $1`, [name]);

    if (!rowCount) await admin.query(`create database ${name}`);
  });
}

async function dropMatching(chosen: (names: string[]) => string[], base: string): Promise<void> {
  await withAdmin(baseDatabaseUrl(process.env), async (admin) => {
    const { rows } = await admin.query<{ datname: string }>(`select datname from pg_database where datname like $1`, [`${base}\\_%`]);

    for (const name of chosen(rows.map((row) => row.datname))) await dropDatabase(admin, name);
  });
}

function dropDatabase(admin: postgres.Client, name: string): Promise<void> {
  return admin
    .query(`drop database if exists "${name}" with (force)`)
    .then(() => undefined)
    .catch((error: unknown) => {
      console.warn(`could not drop test database ${name}: ${error instanceof Error ? error.message : String(error)}`);
    });
}

async function withAdmin(serverUrl: URL, run: (admin: postgres.Client) => Promise<void>): Promise<void> {
  const adminUrl = new URL(serverUrl);

  adminUrl.pathname = "/postgres";
  const admin = new postgres.Client({ connectionString: adminUrl.toString() });

  await admin.connect();

  try {
    await run(admin);
  } finally {
    await admin.end();
  }
}

function baseDatabaseUrl(env: NodeJS.ProcessEnv): URL {
  return new URL(env.FLOOR_TEST_DATABASE_URL ?? DEFAULT_TEST_DATABASE_URL);
}

function runPid(name: string, base: string, host: string): number | undefined {
  const match = new RegExp(`^${base}_${SUITE_PATTERN}_h${host}_r(\\d+)_w\\d+$`).exec(name);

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
