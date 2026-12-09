import postgres from "pg";
import { describe, expect, it, vi } from "vitest";
import { describeOnPostgres } from "./pg-test-pool.js";
import { openTestPool, staleTestDatabases, testDatabaseUrl, testDatabasesSetup } from "./test-database.js";
import {
  CHECKPOINT_UNDER_LOAD_TIMEOUT_MS,
  deadPid,
  otherHost,
  ownHost,
  serverDatabaseUrl,
  useScratchServer,
} from "./test-database.fixtures.js";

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

const ignoreForcedDisconnect = (): void => undefined;

describeOnPostgres("testDatabasesSetup on a real Postgres", { timeout: CHECKPOINT_UNDER_LOAD_TIMEOUT_MS }, () => {
  const { admin, existing, workerName } = useScratchServer("floor_test_dbwsetup");
  const dead = deadPid();
  const deadName = workerName("api", ownHost, dead);
  const ownName = workerName("store", ownHost, process.pid);
  const liveOtherRunName = workerName("api", ownHost, process.ppid);
  const otherHostLiveName = workerName("api", otherHost, process.pid);
  const otherHostDeadName = workerName("api", otherHost, dead);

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
    const pool = new postgres.Pool({ connectionString: serverDatabaseUrl(ownName) });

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
    const unsignalledName = workerName("api", ownHost, 1);

    await admin.query(`create database "${unsignalledName}"`);
    const teardown = await testDatabasesSetup("store");
    const afterStart = await existing();

    await teardown();
    expect(afterStart).toEqual([unsignalledName]);
  });

  it("start names the suite, host and run, so worker 2 gets its own database", async () => {
    const teardown = await testDatabasesSetup("store");
    const workerUrl = testDatabaseUrl({ ...process.env, VITEST_POOL_ID: "2" });

    await teardown();
    expect(new URL(workerUrl).pathname).toEqual(`/${workerName("store", ownHost, process.pid, 2)}`);
  });

  it("start refuses the suite e2e, whose databases its teardown would never match", async () => {
    await expect(testDatabasesSetup("e2e")).rejects.toThrow(
      new Error('the test suite "e2e" is not lowercase letters only, so its databases could never be dropped'),
    );
  });
});

const BACKEND_EXIT_TIMEOUT_MS = 2_000;

describeOnPostgres("a failing step on a real Postgres", { timeout: CHECKPOINT_UNDER_LOAD_TIMEOUT_MS }, () => {
  const { admin, existing, workerName } = useScratchServer("floor_test_dbwfail");
  const dead = deadPid();
  const stuckStale = workerName("api", ownHost, dead);
  const otherStale = workerName("api", ownHost, dead, 2);
  const stuckOwn = workerName("store", ownHost, process.pid);
  const otherOwn = workerName("store", ownHost, process.pid, 2);
  const brokenName = "floor_test_dbwfail_migrationbroken";

  async function connectionsTo(name: string): Promise<number> {
    const { rows } = await admin.query<{ total: string }>(`select count(*) as total from pg_stat_activity where datname = $1`, [name]);

    return Number(rows[0]?.total);
  }

  async function stuckAndOther(stuck: string, other: string): Promise<void> {
    await admin.query(`create database "${stuck}"`);
    await admin.query(`alter database "${stuck}" is_template true`);
    await admin.query(`create database "${other}"`);
  }

  it("start resolves, drops the other stale database and warns of the template one that cannot be dropped", async () => {
    const warnings: string[] = [];
    const warn = vi.spyOn(console, "warn").mockImplementation((...parts: unknown[]) => void warnings.push(parts.join(" ")));

    await stuckAndOther(stuckStale, otherStale);
    const resolved = await testDatabasesSetup("store").then(
      async (teardown) => {
        await teardown();

        return true;
      },
      () => false,
    );
    const remaining = await existing();

    warn.mockRestore();
    expect({ resolved, remaining, warned: warnings.some((line) => line.includes(stuckStale)) }).toEqual({ resolved: true, remaining: [stuckStale], warned: true });
  });

  it("teardown resolves, drops the other database of this run and warns of the template one that cannot be dropped", async () => {
    const warnings: string[] = [];
    const teardown = await testDatabasesSetup("store");
    const warn = vi.spyOn(console, "warn").mockImplementation((...parts: unknown[]) => void warnings.push(parts.join(" ")));

    await stuckAndOther(stuckOwn, otherOwn);
    const resolved = await teardown().then(
      () => true,
      () => false,
    );
    const remaining = await existing();

    warn.mockRestore();
    expect({ resolved, remaining, warned: warnings.some((line) => line.includes(stuckOwn)) }).toEqual({ resolved: true, remaining: [stuckOwn], warned: true });
  });

  it("openTestPool rejects and leaves no connection open when the migration fails", async () => {
    await admin.query(`create database "${brokenName}"`);
    const broken = new postgres.Client({ connectionString: serverDatabaseUrl(brokenName) });

    await broken.connect();
    await broken.query(`create table schema_migrations (name integer)`);
    await broken.end();

    const rejected = await openTestPool(serverDatabaseUrl(brokenName)).then(
      () => false,
      () => true,
    );
    const connections = await vi
      .waitFor(
        async () => {
          const open = await connectionsTo(brokenName);

          if (open > 0) throw new Error(`${open} connections still open`);

          return open;
        },
        { timeout: BACKEND_EXIT_TIMEOUT_MS },
      )
      .catch(() => connectionsTo(brokenName));

    expect({ rejected, connections }).toEqual({ rejected: true, connections: 0 });
  });
});
