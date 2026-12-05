import { expect, it } from "vitest";
import { FIXED_NOW, runScenarios, startReviewRunOn } from "./assembly-run-store.fixtures.js";
import type { FloorNotice, RunNotifier } from "./run-notifier.js";
import { describeOnEachStore, type StoreHarnessWith } from "./store-harness.fixtures.js";

const POLL_MS = 10;
const PATIENCE_MS = 5000;
const QUIET_MS = 100;

type Harness = StoreHarnessWith<"runs" | "definitions" | "records" | "notifier">;

interface Silencing {
  notifier: RunNotifier;
  stops: (() => void)[];
}

function sleep(delay: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, delay));
}

async function until(isTrue: () => boolean): Promise<void> {
  for (let waited = 0; waited < PATIENCE_MS && !isTrue(); waited += POLL_MS) await sleep(POLL_MS);
}

async function listeningToRun(harness: Harness, runId: string, notifier: RunNotifier = harness.notifier()): Promise<{ heard: string[]; stop: () => void }> {
  const heard: string[] = [];
  const stop = await notifier.subscribe(runId, { changed: () => heard.push("changed"), resync: () => heard.push("resync") });

  return { heard, stop };
}

async function listeningToFloor(harness: Harness, notifier: RunNotifier = harness.notifier()): Promise<{ heard: FloorNotice[]; stop: () => void }> {
  const heard: FloorNotice[] = [];
  const stop = await notifier.subscribeFloor({ told: (notice) => heard.push(notice), resync: () => undefined });

  return { heard, stop };
}

function startedRun(harness: Harness, pullRequest = 412): Promise<string> {
  return startReviewRunOn(() => harness.runs(), "github.com/re-cinq/lore", `https://github.com/re-cinq/lore/pull/${pullRequest}`);
}

async function twoRuns(harness: Harness): Promise<{ watched: string; other: string; otherVisitId: string }> {
  await runScenarios(harness).seedReviewLine();
  const watched = await startedRun(harness, 1);
  const other = await startedRun(harness, 2);
  const { visit } = await harness.runs().openVisit(other, "review", 1);

  return { watched, other, otherVisitId: visit.id };
}

describeOnEachStore(
  "RunNotifier",
  (harness) => {
    it("tells a subscriber to run A nothing when run B's journal grows", async () => {
      const { watched, other, otherVisitId } = await twoRuns(harness);
      const floor = await listeningToFloor(harness);
      const run = await listeningToRun(harness, watched);

      await harness.runs().report(otherVisitId, { outcome: "failed", error: "lint failed" });
      await until(() => floor.heard.some((notice) => notice.run === other && notice.kind === "visit_reported"));
      await sleep(QUIET_MS);

      expect(run.heard).toEqual([]);
    });

    it.each([
      { title: "tells nobody once the returned stop function has been called", silence: async ({ stops }: Silencing) => stops.forEach((stop) => stop()) },
      { title: "tells a subscriber nothing once the notifier is closed", silence: ({ notifier }: Silencing) => notifier.close() },
    ])("$title", async ({ silence }) => {
      const { watched } = await twoRuns(harness);
      const notifier = harness.notifier();
      const floor = await listeningToFloor(harness, notifier);
      const run = await listeningToRun(harness, watched, notifier);

      await silence({ notifier, stops: [run.stop, floor.stop] });
      await harness.runs().openVisit(watched, "review", 1);
      await sleep(QUIET_MS);

      expect({ run: run.heard, floor: floor.heard }).toEqual({ run: [], floor: [] });
    });

    it("tells a run subscriber of a visit opened", async () => {
      const { watched } = await twoRuns(harness);
      const run = await listeningToRun(harness, watched);

      await harness.runs().openVisit(watched, "review", 1);
      await until(() => run.heard.length > 0);

      expect(run.heard).toEqual(["changed"]);
    });

    it("tells a run subscriber of a visit reported", async () => {
      const { other, otherVisitId } = await twoRuns(harness);
      const run = await listeningToRun(harness, other);

      await harness.runs().report(otherVisitId, { outcome: "failed", error: "lint failed" });
      await until(() => run.heard.length > 0);

      expect(run.heard[0]).toBe("changed");
    });

    it("tells a run subscriber once per append of a record", async () => {
      const { other, otherVisitId } = await twoRuns(harness);
      const run = await listeningToRun(harness, other);

      await harness.records().append(otherVisitId, [{ kind: "turn", body: {}, occurredAt: FIXED_NOW }]);
      await harness.records().append(otherVisitId, [{ kind: "turn", body: {}, occurredAt: FIXED_NOW }]);
      await until(() => run.heard.length >= 2);
      await sleep(QUIET_MS);

      expect(run.heard).toEqual(["changed", "changed"]);
    });

    it("tells a floor subscriber of a run started, by its id and the kind run_started", async () => {
      await runScenarios(harness).seedReviewLine();
      const floor = await listeningToFloor(harness);

      const runId = await startedRun(harness);
      await until(() => floor.heard.length > 0);

      expect(floor.heard).toEqual([{ run: runId, kind: "run_started" }]);
    });

    it("tells a floor subscriber of a visit opened and one reported, and of no record", async () => {
      await runScenarios(harness).seedReviewLine();
      const runId = await startedRun(harness);
      const floor = await listeningToFloor(harness);

      const { visit } = await harness.runs().openVisit(runId, "review", 1);
      await harness.records().append(visit.id, [{ kind: "turn", body: {}, occurredAt: FIXED_NOW }]);
      await harness.runs().report(visit.id, { outcome: "failed", error: "lint failed" });
      await until(() => floor.heard.some((notice) => notice.kind === "visit_reported"));
      await sleep(QUIET_MS);

      expect(floor.heard).toEqual([
        { run: runId, kind: "visit_opened" },
        { run: runId, kind: "visit_reported" },
      ]);
    });

    it("tells a floor subscriber of a run reopened, by its id and the kind run_reopened", async () => {
      await runScenarios(harness).seedReviewLine();
      const runId = await startedRun(harness);
      await harness.runs().cancel(runId, "not needed");
      const floor = await listeningToFloor(harness);

      await harness.runs().openVisitByHand(runId, "review", "ana");
      await until(() => floor.heard.some((notice) => notice.kind === "run_reopened"));

      expect(floor.heard.filter((notice) => notice.kind === "run_reopened")).toEqual([{ run: runId, kind: "run_reopened" }]);
    });
  },
  { needs: ["runs", "definitions", "records", "notifier"] },
);
