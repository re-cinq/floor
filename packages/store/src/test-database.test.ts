import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { hostname } from "node:os";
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

  it("answers today's URL when VITEST_POOL_ID is absent", () => {
    expect(testDatabaseUrl({ FLOOR_TEST_SUITE: "api", FLOOR_TEST_RUN: "123", FLOOR_TEST_HOST: "1a2b3c4d" })).toEqual(TODAYS_URL);
  });

  it("answers today's URL when FLOOR_TEST_HOST is absent", () => {
    expect(testDatabaseUrl({ FLOOR_TEST_SUITE: "api", FLOOR_TEST_RUN: "123", VITEST_POOL_ID: "3" })).toEqual(TODAYS_URL);
  });

  it("keeps the host, port and credentials of a custom FLOOR_TEST_DATABASE_URL", () => {
    const env = {
      FLOOR_TEST_DATABASE_URL: "postgres://tester:secret@db.example:6543/mine",
      FLOOR_TEST_SUITE: "store",
      FLOOR_TEST_HOST: "1a2b3c4d",
      FLOOR_TEST_RUN: "9",
      VITEST_POOL_ID: "2",
    };

    expect(testDatabaseUrl(env)).toEqual("postgres://tester:secret@db.example:6543/mine_store_h1a2b3c4d_r9_w2");
  });

  it("names the worker's database after base, suite, host, run and pool id", () => {
    const env = { FLOOR_TEST_SUITE: "api", FLOOR_TEST_HOST: "1a2b3c4d", FLOOR_TEST_RUN: "123", VITEST_POOL_ID: "3" };

    expect(testDatabaseUrl(env)).toEqual("postgres://postgres:floor@localhost:5433/floor_test_api_h1a2b3c4d_r123_w3");
  });
});

describe("staleTestDatabases", () => {
  const isAlive = (pid: number): boolean => pid === 100;
  const host = "1a2b3c4d";

  it("lists only the databases of dead pids, never live ones or names outside the pattern", () => {
    const names = [
      "floor_test_api_h1a2b3c4d_r100_w1",
      "floor_test_api_h1a2b3c4d_r200_w1",
      "floor_test_store_h1a2b3c4d_r300_w4",
      "floor_test",
      "floor",
      "postgres",
      "floor_test_api_template",
      "floor_test_api_h1a2b3c4d_rabc_w1",
    ];

    expect(staleTestDatabases(names, "floor_test", host, isAlive)).toEqual(["floor_test_api_h1a2b3c4d_r200_w1", "floor_test_store_h1a2b3c4d_r300_w4"]);
  });

  it("never lists a dead pid's database of another host", () => {
    expect(staleTestDatabases(["floor_test_api_h99999999_r200_w1"], "floor_test", host, isAlive)).toEqual([]);
  });

  it("ignores names without the host part", () => {
    expect(staleTestDatabases(["floor_test_api_r200_w1"], "floor_test", host, isAlive)).toEqual([]);
  });

  it("lists a dead pid's database of this host", () => {
    expect(staleTestDatabases(["floor_test_api_h1a2b3c4d_r200_w1"], "floor_test", host, isAlive)).toEqual(["floor_test_api_h1a2b3c4d_r200_w1"]);
  });
});

const CHECKPOINT_UNDER_LOAD_TIMEOUT_MS = 60_000;
const ignoreForcedDisconnect = (): void => undefined;

describe("testDatabasesSetup on a real Postgres", { timeout: CHECKPOINT_UNDER_LOAD_TIMEOUT_MS }, () => {
  const base = "floor_test_dbwsetup";
  const priorEnv = { ...process.env };
  const deadPid = spawnSync(process.execPath, ["-e", ""]).pid;
  const ownHost = createHash("sha256").update(hostname()).digest("hex").slice(0, 8);
  const otherHost = ownHost === "ffffffff" ? "eeeeeeee" : "ffffffff";
  const deadName = `${base}_api_h${ownHost}_r${deadPid}_w1`;
  const ownName = `${base}_store_h${ownHost}_r${process.pid}_w1`;
  const liveOtherRunName = `${base}_api_h${ownHost}_r${process.ppid}_w1`;
  const otherHostLiveName = `${base}_api_h${otherHost}_r${process.pid}_w1`;
  const otherHostDeadName = `${base}_api_h${otherHost}_r${deadPid}_w1`;
  const adminUrl = "postgres://postgres:floor@localhost:5433/postgres";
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

  it("start keeps a dead pid's database of another host", async () => {
    await admin.query(`create database "${otherHostDeadName}"`);

    const teardown = await testDatabasesSetup("store");
    const afterStart = await existing();

    await teardown();
    expect(afterStart).toEqual([otherHostDeadName]);
  });

  it("teardown keeps the databases of another live run and of another host", async () => {
    await admin.query(`create database "${ownName}"`);
    await admin.query(`create database "${liveOtherRunName}"`);
    await admin.query(`create database "${otherHostLiveName}"`);

    const teardown = await testDatabasesSetup("store");

    await teardown();
    expect(await existing()).toEqual([liveOtherRunName, otherHostLiveName].sort());
  });
  it("start keeps the database of pid 1, a live run it may not signal", async () => {
    const unsignalledName = `${base}_api_h${ownHost}_r1_w1`;

    await admin.query(`create database "${unsignalledName}"`);
    const teardown = await testDatabasesSetup("store");
    const afterStart = await existing();

    await teardown();
    expect(afterStart).toEqual([unsignalledName]);
  });
});
