import { beforeEach, describe, expect, it } from "vitest";
import { BlobsStore } from "./blobs.js";
import { setupTestPool } from "./pg-test-pool.js";

const pool = setupTestPool();

beforeEach(async () => {
  await pool().query("truncate blobs, definitions, assembly_runs, station_runs, station_run_records restart identity cascade");
});

const LATER = new Date("2100-01-01T00:00:00Z");
const EARLIER = new Date("2000-01-01T00:00:00Z");

function store(): BlobsStore {
  return new BlobsStore({ connection: pool() });
}

describe("BlobsStore.reapUnreferenced", () => {
  it("keeps a blob referenced by a start item's ref", async () => {
    const { hash } = await store().put(Buffer.from("kept"));
    await pool().query(
      `insert into assembly_runs (id, line_id, line_hash, repo, start_items) values (gen_random_uuid(), 'l', 'h', 'r', $1::jsonb)`,
      [JSON.stringify({ finding: { kind: "file", ref: hash, by: "start" } })],
    );

    const reaped = await store().reapUnreferenced(LATER);

    expect(reaped).not.toContain(hash);
  });

  it("keeps a blob referenced by a produced report value", async () => {
    const { hash } = await store().put(Buffer.from("kept"));
    const run = await pool().query(
      `insert into assembly_runs (id, line_id, line_hash, repo, start_items) values (gen_random_uuid(), 'l', 'h', 'r', '{}'::jsonb) returning id`,
    );
    const runRow = run.rows[0];
    const runId: string = runRow.id;

    await pool().query(
      `insert into station_runs (station_run_id, assembly_run_id, node_id, iteration, input, report)
       values (gen_random_uuid(), $1, 'n', 1, '{}'::jsonb, $2::jsonb)`,
      [runId, JSON.stringify({ outcome: "success", produced: { finding: hash } })],
    );

    const reaped = await store().reapUnreferenced(LATER);

    expect(reaped).not.toContain(hash);
  });

  it("reaps a blob nothing references", async () => {
    const { hash } = await store().put(Buffer.from("orphan"));

    const reaped = await store().reapUnreferenced(LATER);

    expect(reaped).toContain(hash);
  });

  it("removes a reaped blob from the store", async () => {
    const { hash } = await store().put(Buffer.from("orphan"));

    await store().reapUnreferenced(LATER);

    expect(await store().get(hash)).toBeNull();
  });

  it("leaves a blob stored too recently, which a visit still running may yet name", async () => {
    const { hash } = await store().put(Buffer.from("just uploaded"));

    expect(await store().reapUnreferenced(EARLIER)).not.toContain(hash);
  });

  it("keeps a file a line seeds into its runs", async () => {
    const { hash } = await store().put(Buffer.from("template"));

    await pool().query(`insert into definitions (kind, id, hash, body) values ('line', 'l', 'h', $1::jsonb)`, [JSON.stringify({ files: { template: hash } })]);

    expect(await store().reapUnreferenced(LATER)).not.toContain(hash);
  });

  it("keeps a file a visit still running has uploaded and not yet reported", async () => {
    const { hash } = await store().put(Buffer.from("uploaded"));

    await pool().query(
      `insert into station_run_records (station_run_id, kind, seq, body, at) values (gen_random_uuid(), 'produced', 1, $1::jsonb, now())`,
      [JSON.stringify({ name: "note", ref: hash })],
    );

    expect(await store().reapUnreferenced(LATER)).not.toContain(hash);
  });
});
