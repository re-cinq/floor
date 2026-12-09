import { expect, it } from "vitest";
import { runIdsByPage, setupStoreFixture, startReviewRunOn } from "./assembly-run-store.fixtures.js";
import { describeOnPostgres } from "./pg-test-pool.js";

const { pool, store, seedReviewLine, openEntryVisit } = setupStoreFixture();

describeOnPostgres("AssemblyRunStore.list order and cursor", () => {
  it("keeps runs created within one millisecond in order across a page boundary", async () => {
    await seedReviewLine();
    const runIds: string[] = [];

    for (const index of [1, 2, 3]) {
      runIds.push(await startReviewRunOn(store, "github.com/a/a", `https://github.com/a/a/pull/${index}`));
    }

    const [first, second, third] = runIds;

    await pool().query("update assembly_runs set created_at = '2026-03-01 10:00:00.000123+00' where id = $1", [first]);
    await pool().query("update assembly_runs set created_at = '2026-03-01 10:00:00.000456+00' where id = $1", [second]);
    await pool().query("update assembly_runs set created_at = '2026-03-01 10:00:00.000789+00' where id = $1", [third]);
    const pages = await runIdsByPage(store, 1);

    expect(pages.flat()).toEqual([third, second, first]);
  });
});

describeOnPostgres("AssemblyRunStore.currentNode", () => {
  it("is the most recently opened of two open visits", async () => {
    const { runId } = await openEntryVisit();

    await store().openVisit(runId, "review", 1, 1);
    await pool().query("update station_runs set node_id = 'again' where assembly_run_id = $1 and branch = 1", [runId]);

    expect(await store().currentNode(runId)).toBe("again");
  });
});
