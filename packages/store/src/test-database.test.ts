import { spawnSync } from "node:child_process";
import postgres from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { staleTestDatabases, testDatabaseUrl, testDatabasesSetup } from "./test-database.js";

const TODAYS_URL = "postgres://postgres:floor@localhost:5433/floor_test";

describe("testDatabaseUrl", () => {
  it("answers today's URL when FLOOR_TEST_SUITE and FLOOR_TEST_RUN are absent", () => {
    expect(testDatabaseUrl({ VITEST_POOL_ID: "3" })).toEqual(TODAYS_URL);
  });

  it("answers today's URL when FLOOR_TEST_RUN is absent", () => {
    expect(testDatabaseUrl({ FLOOR_TEST_SUITE: "api", VITEST_POOL_ID: "3" })).toEqual(TODAYS_URL);
  });

  it("keeps the host, port and credentials of a custom FLOOR_TEST_DATABASE_URL", () => {
    const env = {
      FLOOR_TEST_DATABASE_URL: "postgres://tester:secret@db.example:6543/mine",
      FLOOR_TEST_SUITE: "store",
      FLOOR_TEST_RUN: "9",
      VITEST_POOL_ID: "2",
    };

    expect(testDatabaseUrl(env)).toEqual("postgres://tester:secret@db.example:6543/mine_store_r9_w2");
  });

  it("names the worker's database after base, suite, run and pool id", () => {
    const env = { FLOOR_TEST_SUITE: "api", FLOOR_TEST_RUN: "123", VITEST_POOL_ID: "3" };

    expect(testDatabaseUrl(env)).toEqual("postgres://postgres:floor@localhost:5433/floor_test_api_r123_w3");
  });
});

describe("staleTestDatabases", () => {
  const isAlive = (pid: number): boolean => pid === 100;

  it("lists only the databases of dead pids, never live ones or names outside the pattern", () => {
    const names = [
      "floor_test_api_r100_w1",
      "floor_test_api_r200_w1",
      "floor_test_store_r300_w4",
      "floor_test",
      "floor",
      "postgres",
      "floor_test_api_template",
      "floor_test_api_rabc_w1",
    ];

    expect(staleTestDatabases(names, "floor_test", isAlive)).toEqual(["floor_test_api_r200_w1", "floor_test_store_r300_w4"]);
  });
});

const CHECKPOINT_UNDER_LOAD_TIMEOUT_MS = 60_000;
const ignoreForcedDisconnect = (): void => undefined;

describe("testDatabasesSetup on a real Postgres", { timeout: CHECKPOINT_UNDER_LOAD_TIMEOUT_MS }, () => {
  const base = "floor_test_dbwsetup";
  const adminUrl = "postgres://postgres:floor@localhost:5433/postgres";
  const priorEnv = { ...process.env };
  const deadPid = spawnSync(process.execPath, ["-e", ""]).pid;
  const deadName = `${base}_api_r${deadPid}_w1`;
  const ownName = `${base}_store_r${process.pid}_w1`;
  const admin = new postgres.Client({ connectionString: adminUrl });

  async function existing(): Promise<string[]> {
    const { rows } = await admin.query<{ datname: string }>(`select datname from pg_database where datname like $1 order by datname`, [`${base}%`]);

    return rows.map((row) => row.datname);
  }

  async function dropAll(): Promise<void> {
    for (const name of await existing()) await admin.query(`drop database if exists "${name}" with (force)`);
  }

  beforeAll(async () => {
    process.env.FLOOR_TEST_DATABASE_URL = `postgres://postgres:floor@localhost:5433/${base}`;
    await admin.connect();
    await dropAll();
  });

  beforeEach(dropAll);

  afterAll(async () => {
    await dropAll();
    await admin.end();
    process.env = priorEnv;
  });

  it("start drops a dead pid's database and keeps the one named for this process", async () => {
    await admin.query(`create database "${deadName}"`);
    await admin.query(`create database "${ownName}"`);

    const teardown = await testDatabasesSetup("store");
    const afterStart = await existing();

    await teardown();
    expect(afterStart).toEqual([ownName]);
  });

  it("teardown drops this run's databases while a pool is still connected", async () => {
    await admin.query(`create database "${ownName}"`);
    const teardown = await testDatabasesSetup("store");
    const pool = new postgres.Pool({ connectionString: `postgres://postgres:floor@localhost:5433/${ownName}` });

    pool.on("error", ignoreForcedDisconnect);
    await pool.query("select 1");
    await teardown();
    const afterTeardown = await existing();

    await pool.end().catch(() => undefined);
    expect(afterTeardown).toEqual([]);
  });
});
