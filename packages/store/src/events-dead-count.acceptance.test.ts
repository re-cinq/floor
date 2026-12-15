import { expect, it } from "vitest";
import { describeOnPostgres, setupTestPool } from "./pg-test-pool.js";

const pool = setupTestPool();

describeOnPostgres("EventStore.deadCount query plan", () => {
  it("counts dead events without a sequential scan of events", async () => {
    const client = await pool().connect();

    try {
      await client.query("begin");
      await client.query("set local enable_seqscan = off");
      const { rows } = await client.query<Record<string, string>>("explain select count(*) as count from events where dead_at is not null");
      const plan = rows.flatMap((row) => Object.values(row)).join("\n");

      expect(plan).not.toContain("Seq Scan on events");
    } finally {
      await client.query("rollback");
      client.release();
    }
  });
});
