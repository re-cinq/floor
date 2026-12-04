import { expect, it } from "vitest";
import { Refusal } from "@re-cinq/floor-assembly-lines";
import { runScenarios, startItems, startReviewRunOn } from "./assembly-run-store.fixtures.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";

const BEFORE_THE_RUNS = new Date("2019-01-01T00:00:00Z");
const AFTER_THE_RUNS = new Date("2999-01-01T00:00:00Z");

describeOnEachStore("RunStore.list since", (harness) => {
  const { store, seedReviewLine } = runScenarios(harness);

  const startRunOn = (repo: string, prUrl: string) => startReviewRunOn(store, repo, prUrl);

  it("combines with repo", async () => {
    await seedReviewLine();
    await startRunOn("github.com/a/a", "https://github.com/a/a/pull/1");
    await startRunOn("github.com/b/b", "https://github.com/b/b/pull/1");

    const page = await store().list({ repo: "github.com/a/a", since: BEFORE_THE_RUNS }, { limit: 10 });

    expect(page.items.map((run) => run.repo)).toEqual(["github.com/a/a"]);
  });

  it("pages on with the cursor while the floor holds", async () => {
    await seedReviewLine();
    await startRunOn("github.com/a/a", "https://github.com/a/a/pull/1");
    await startRunOn("github.com/a/a", "https://github.com/a/a/pull/2");
    await startRunOn("github.com/a/a", "https://github.com/a/a/pull/3");
    const first = await store().list({ since: BEFORE_THE_RUNS }, { limit: 2 });

    const second = await store().list({ since: BEFORE_THE_RUNS }, { limit: 2, cursor: first.nextCursor ?? undefined });

    expect({ first: first.items.length, second: second.items.length }).toEqual({ first: 2, second: 1 });
  });

  it("returns nothing when the floor is after every run", async () => {
    await seedReviewLine();
    await startRunOn("github.com/a/a", "https://github.com/a/a/pull/1");

    const page = await store().list({ since: AFTER_THE_RUNS }, { limit: 10 });

    expect(page.items).toEqual([]);
  });
}, { needs: ["runs", "definitions"] });

describeOnEachStore("RunStore.list repo", (harness) => {
  const { store, seedDigestLine } = runScenarios(harness);

  it("answers only the runs with no repo for a null repo", async () => {
    await seedDigestLine();
    await store().start({ lineId: "digest", repo: "github.com/re-cinq/lore", startItems: {} });
    await store().start({ lineId: "digest", repo: null, startItems: {} });

    const page = await store().list({ repo: null }, { limit: 10 });

    expect(page.items.map((run) => run.repo)).toEqual([null]);
  });
}, { needs: ["runs", "definitions"] });

describeOnEachStore("RunStore.list cursor", (harness) => {
  const { store, seedReviewLine } = runScenarios(harness);

  it.each(["not-a-cursor", "0f3c9d2e-7b1a-4c5d-8e6f-1a2b3c4d5e6f", "MjAyNi0wMy0wMV9ub3QtYS11dWlk"])("refuses the cursor %s", async (cursor) => {
    await seedReviewLine();

    await expect(store().list({ since: BEFORE_THE_RUNS }, { limit: 2, cursor })).rejects.toThrow(new Refusal("malformed cursor"));
  });
}, { needs: ["runs", "definitions"] });

describeOnEachStore("RunStore.currentNode", (harness) => {
  const { store, seedReviewLine, openEntryVisit } = runScenarios(harness);

  it("is null for a run with no visits", async () => {
    await seedReviewLine();
    const { run } = await store().start({ lineId: "code-review", repo: "github.com/a/a", startItems: startItems() });

    expect(await store().currentNode(run.id)).toBeNull();
  });

  it("is the node of the open visit", async () => {
    const { runId } = await openEntryVisit();

    expect(await store().currentNode(runId)).toBe("review");
  });

  it("is the open visit, not a later one already reported", async () => {
    const { runId } = await openEntryVisit();

    await store().openVisit(runId, "retrospective", 1);

    expect(await store().currentNode(runId)).toBe("review");
  });

  it("is the last visit opened when none is open", async () => {
    const { runId, visitId } = await openEntryVisit();

    await store().report(visitId, { outcome: "success" });
    await store().openVisit(runId, "retrospective", 1);

    expect(await store().currentNode(runId)).toBe("retrospective");
  });
}, { needs: ["runs", "definitions"] });

describeOnEachStore("RunStore.visits station", (harness) => {
  const { store, openEntryVisit } = runScenarios(harness);

  it("keeps the visits of the named station only", async () => {
    const { runId, visitId } = await openEntryVisit();

    await store().report(visitId, { outcome: "success" });
    await store().openVisit(runId, "retrospective", 1);
    const visits = await store().visits(runId, { station: "review" });

    expect(visits.map((visit) => visit.nodeId)).toEqual(["review"]);
  });

  it("returns nothing for a station no visit was at", async () => {
    const { runId } = await openEntryVisit();

    expect(await store().visits(runId, { station: "nowhere" })).toEqual([]);
  });
}, { needs: ["runs", "definitions"] });

describeOnEachStore("RunStore.hasOpenRun", (harness) => {
  const { store, seedReviewLine, seedDigestLine } = runScenarios(harness);

  async function startReviewRun(): Promise<string> {
    const { run } = await store().start({ lineId: "code-review", repo: "github.com/a/a", startItems: startItems() });

    return run.id;
  }

  it("is false for a line with no runs", async () => {
    await seedReviewLine();

    expect(await store().hasOpenRun("code-review")).toBe(false);
  });

  it("is true while a run of the line is open", async () => {
    await seedReviewLine();
    await startReviewRun();

    expect(await store().hasOpenRun("code-review")).toBe(true);
  });

  it("is false once the line's only run is cancelled", async () => {
    await seedReviewLine();
    const runId = await startReviewRun();

    await store().cancel(runId, "no longer needed");

    expect(await store().hasOpenRun("code-review")).toBe(false);
  });

  it("is false for a line while only another line has an open run", async () => {
    await seedReviewLine();
    await seedDigestLine();
    await startReviewRun();

    expect(await store().hasOpenRun("digest")).toBe(false);
  });
}, { needs: ["runs", "definitions"] });
