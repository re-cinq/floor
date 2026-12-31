import { expect, it } from "vitest";
import { FAN_STATIONS, fanLine } from "@re-cinq/floor-assembly-lines";
import { runScenarios, startPayloadsOf } from "./assembly-run-store.fixtures.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";
import type { LineBody, Report } from "./types.js";

const roundedLine: LineBody = fanLine({
  edges: [
    ...fanLine().edges,
    { from: "split", to: "split", on: "retry", iterationMax: 1 },
    { from: "split", to: "failed", on: "failed" },
    { from: "merge", to: "split", on: "changes_requested", iterationMax: 3 },
  ],
});

const succeeded = (result?: string): Report => (result === undefined ? { outcome: "success" } : { outcome: "success", produced: { result } });

describeOnEachStore("RunStore across a fan-out round that lists nothing", (harness) => {
  const { store, events, definitions } = runScenarios(harness);

  async function startRounded(): Promise<string> {
    await definitions().put("line", "rounded-fan", roundedLine);
    await definitions().put("station", "splitter", { ...FAN_STATIONS.splitter!, outcomes: ["success", "failed", "retry"] });
    await definitions().put("station", "worker", FAN_STATIONS.worker!);
    await definitions().put("station", "merger", { ...FAN_STATIONS.merger!, outcomes: ["success", "changes_requested"] });
    const { run } = await store().start({ lineId: "rounded-fan", repo: null, startItems: {} });

    return run.id;
  }

  async function reportOn(runId: string, step: { node: string; iteration: number; branch?: number }, report: Report): Promise<void> {
    const { visit } = await store().openVisit(runId, step.node, step.iteration, step.branch);

    await store().report(visit.id, report);
  }

  const listAt = (runId: string, iteration: number, listed: string): Promise<void> => reportOn(runId, { node: "split", iteration }, { outcome: "success", produced: { items: listed } });

  async function branchesReport(runId: string, iteration: number, results: (string | undefined)[]): Promise<void> {
    for (const [branch, result] of results.entries()) await reportOn(runId, { node: "work", iteration, branch }, succeeded(result));
  }

  async function runIntoSecondRound(): Promise<string> {
    const runId = await startRounded();

    await listAt(runId, 1, `["x","y"]`);
    await branchesReport(runId, 1, ["r1-x", "r1-y"]);
    await reportOn(runId, { node: "merge", iteration: 1 }, { outcome: "changes_requested" });

    return runId;
  }

  async function collectedAt(runId: string, iteration: number): Promise<unknown> {
    const { visit } = await store().openVisit(runId, "merge", iteration);
    const { needs } = visit.brief;

    return JSON.parse(needs.results!);
  }

  const startsOf = (runId: string, node: string) => startPayloadsOf(events, runId, node);

  it("collects [] at iteration 2 when the second round lists []", async () => {
    const runId = await runIntoSecondRound();

    await listAt(runId, 2, "[]");

    expect(await collectedAt(runId, 2)).toEqual([]);
  });

  it("collects [] at iteration 2 when the second round lists the text nothing left", async () => {
    const runId = await runIntoSecondRound();

    await listAt(runId, 2, "nothing left");

    expect(await collectedAt(runId, 2)).toEqual([]);
  });

  it("collects [] at iteration 2 when neither branch of the second round produced a result", async () => {
    const runId = await runIntoSecondRound();

    await listAt(runId, 2, `["a","b"]`);
    await branchesReport(runId, 2, [undefined, undefined]);

    expect(await collectedAt(runId, 2)).toEqual([]);
  });

  it("collects [] at iteration 2 when the second round reports success with no list", async () => {
    const runId = await runIntoSecondRound();

    await reportOn(runId, { node: "split", iteration: 2 }, succeeded());

    expect(await collectedAt(runId, 2)).toEqual([]);
  });

  it("collects r2-a and r2-c when the second of 3 branches produced nothing", async () => {
    const runId = await runIntoSecondRound();

    await listAt(runId, 2, `["a","b","c"]`);
    await branchesReport(runId, 2, ["r2-a", undefined, "r2-c"]);

    expect(await collectedAt(runId, 2)).toEqual(["r2-a", "r2-c"]);
  });

  it("collects r2-a when the source retried once in the second round, so its iteration is 3 and the branch's is 2", async () => {
    const runId = await runIntoSecondRound();

    await reportOn(runId, { node: "split", iteration: 2 }, { outcome: "retry" });
    await listAt(runId, 3, `["a"]`);
    await branchesReport(runId, 2, ["r2-a"]);

    expect(await collectedAt(runId, 2)).toEqual(["r2-a"]);
  });

  it("starts the join and no branch when the source reports success with no list", async () => {
    const runId = await startRounded();

    await reportOn(runId, { node: "split", iteration: 1 }, succeeded());

    expect({ work: await startsOf(runId, "work"), merge: await startsOf(runId, "merge") }).toMatchObject({
      work: [],
      merge: [{ runId, nodeId: "merge", iteration: 1 }],
    });
  });

  it("starts the join at iteration 2 when the second round reports success with no list", async () => {
    const runId = await runIntoSecondRound();

    await reportOn(runId, { node: "split", iteration: 2 }, succeeded());

    expect(await startsOf(runId, "merge")).toMatchObject([{ iteration: 1 }, { iteration: 2 }]);
  });

  it("collects [] at iteration 1 when the first round lists []", async () => {
    const runId = await startRounded();

    await listAt(runId, 1, "[]");

    expect(await collectedAt(runId, 1)).toEqual([]);
  });

  it("refuses branch 0 at iteration 1 as no entry 0 when the source reports success with no list", async () => {
    const runId = await startRounded();

    await reportOn(runId, { node: "split", iteration: 1 }, succeeded());

    await expect(store().openVisit(runId, "work", 1, 0)).rejects.toThrow(new Error(`node "work": the list "items" has no entry 0`));
  });

  it("settles the run as failed with no branch when the source reports failed with no list", async () => {
    const runId = await startRounded();

    await reportOn(runId, { node: "split", iteration: 1 }, { outcome: "failed" });

    expect({ outcome: (await store().get(runId))!.outcome, work: await startsOf(runId, "work") }).toEqual({ outcome: "failed", work: [] });
  });
}, { needs: ["runs", "definitions"] });
