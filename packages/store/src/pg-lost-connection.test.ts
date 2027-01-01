import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPool, type PgPool, type PoolClient } from "./pg.js";
import { describeOnPostgres, ensureTestDatabase } from "./pg-test-pool.js";
import { testDatabaseUrl } from "./test-database.js";

ensureTestDatabase();

describeOnPostgres("createPool when Postgres ends a connection", () => {
  let pool: PgPool;
  let admin: PgPool;
  let held: PoolClient | undefined;

  beforeEach(() => {
    pool = createPool(testDatabaseUrl(), { max: 1 });
    admin = createPool(testDatabaseUrl(), { max: 1 });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    held?.release();
    held = undefined;
    await Promise.all([pool.end(), admin.end()]);
  });

  async function backendPid(connection: PgPool | PoolClient): Promise<number> {
    const { rows } = await connection.query<{ pid: number }>("select pg_backend_pid() as pid");

    return rows[0]!.pid;
  }

  async function endIdleBackend(pid: number): Promise<void> {
    const removed = new Promise((resolve) => pool.once("remove", resolve));

    await admin.query("select pg_terminate_backend($1)", [pid]);
    await removed;
  }

  it("answers the next query on a new backend after idle backend termination", async () => {
    const lostPid = await backendPid(pool);

    await endIdleBackend(lostPid);

    expect(await backendPid(pool)).not.toBe(lostPid);
  });

  it("logs one database connection line with the Postgres reason for an idle loss", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await endIdleBackend(await backendPid(pool));

    expect(logged.mock.calls).toEqual([[expect.stringMatching(/database connection.*terminating connection due to administrator command/)]]);
  });

  it("rejects the checked-out client's next query and answers 1 on the pool after backend termination", async () => {
    const client = await pool.connect();
    held = client;
    const pid = await backendPid(client);
    const ended = new Promise((resolve) => client.once("end", resolve));

    await admin.query("select pg_terminate_backend($1)", [pid]);
    await ended;
    const lostQuery = await client.query("select 1").then(
      () => "answered",
      () => "rejected",
    );
    client.release();
    held = undefined;
    const { rows } = await pool.query("select 1 as answer");

    expect({ lostQuery, rows }).toEqual({ lostQuery: "rejected", rows: [{ answer: 1 }] });
  });
});
