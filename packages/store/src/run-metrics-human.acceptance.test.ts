import { expect, it } from "vitest";
import { describeOnEachStore, FIXED_NOW, type StoreHarnessWith } from "./store-harness.fixtures.js";
import type { LineBody, StationBody } from "./types.js";

type HumanMetricsStores = StoreHarnessWith<"runs" | "definitions">;

const HOUR_MS = 3_600_000;
const BOUNDS = [60, 120, 240, 480, 960, 1920, 3840, 7680, 15360, 30720, 61440, 122880, 245760];

const HUMAN_STATION: StationBody = { kind: "human", outcomes: ["approved", "changes_requested"], needs: [], produces: [] };
const AGENT_STATION: StationBody = { kind: "service", outcomes: ["approved", "changes_requested"], needs: [], produces: [] };

function createGate(harness: HumanMetricsStores) {
  let clock = FIXED_NOW;
  const runs = () => harness.runs(() => clock);

  async function seed(): Promise<void> {
    await harness.definitions().put("station", "reviewer", HUMAN_STATION);
    await harness.definitions().put("station", "bot", AGENT_STATION);
    await harness.definitions().put("line", "review-loop", lineOf("approve", "reviewer"));
    await harness.definitions().put("line", "bot-loop", lineOf("approve", "bot"));
  }

  async function open(lineId: string): Promise<{ runId: string; visitId: string }> {
    const runId = (await runs().start({ lineId, repo: null, startItems: {} })).run.id;
    const { visit } = await runs().openVisit(runId, "approve", 1);

    return { runId, visitId: visit.id };
  }

  async function answerAfter(lineId: string, outcome: string, waitSeconds: number): Promise<void> {
    const { visitId } = await open(lineId);

    clock = new Date(clock.getTime() + waitSeconds * 1000);
    await runs().report(visitId, { outcome });
    clock = FIXED_NOW;
  }

  async function visitMarkerByHand(lineId: string): Promise<void> {
    const runId = (await runs().start({ lineId, repo: null, startItems: {} })).run.id;

    await runs().openVisitByHand(runId, "note", "ana");
  }

  async function cancelOpen(lineId: string): Promise<void> {
    const { runId } = await open(lineId);

    await runs().cancel(runId, "stopped");
  }

  return { seed, open, answerAfter, visitMarkerByHand, cancelOpen, metrics: () => runs().metrics(new Date(FIXED_NOW.getTime() + HOUR_MS)) };
}

function bucketCounts(counts: number[]) {
  return BOUNDS.map((upTo, index) => ({ upTo, count: counts[index]! }));
}

describeOnEachStore("RunStore.metrics human gate metrics", (harness) => {
  it("sums a 20 minute and a 25 hour wait into floor_human_wait_seconds, leaving out cancelled and agent visits", async () => {
    const gate = createGate(harness);

    await gate.seed();
    await gate.answerAfter("review-loop", "approved", 1200);
    await gate.answerAfter("review-loop", "changes_requested", 90000);
    await gate.cancelOpen("review-loop");
    await gate.answerAfter("bot-loop", "approved", 5);

    expect((await gate.metrics()).humanWaits).toEqual([
      { labels: { line_id: "review-loop", node_id: "approve" }, buckets: bucketCounts([0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2]), sum: 91200, count: 2 },
    ]);
  });

  it("counts a wait of 3600 seconds in the le 3840 bucket", async () => {
    const gate = createGate(harness);

    await gate.seed();
    await gate.answerAfter("review-loop", "approved", 3600);

    expect((await gate.metrics()).humanWaits).toEqual([
      { labels: { line_id: "review-loop", node_id: "approve" }, buckets: bucketCounts([0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1]), sum: 3600, count: 1 },
    ]);
  });

  it("counts two approved and one changes_requested into floor_human_verdicts_total, leaving out cancelled and agent visits", async () => {
    const gate = createGate(harness);

    await gate.seed();
    await gate.answerAfter("review-loop", "approved", 1);
    await gate.answerAfter("review-loop", "approved", 2);
    await gate.answerAfter("review-loop", "changes_requested", 3);
    await gate.cancelOpen("review-loop");
    await gate.answerAfter("bot-loop", "approved", 4);

    expect((await gate.metrics()).humanVerdicts).toEqual([
      { labels: { line_id: "review-loop", node_id: "approve", outcome: "approved" }, count: 2 },
      { labels: { line_id: "review-loop", node_id: "approve", outcome: "changes_requested" }, count: 1 },
    ]);
  });

  it("adds nothing from an open human visit with no report", async () => {
    const gate = createGate(harness);

    await gate.seed();
    await gate.open("review-loop");

    expect(await gate.metrics()).toMatchObject({ humanWaits: [], humanVerdicts: [] });
  });

  it("adds nothing from a finished visit of a node with no station", async () => {
    const gate = createGate(harness);

    await gate.seed();
    await gate.visitMarkerByHand("review-loop");

    expect(await gate.metrics()).toMatchObject({ humanWaits: [], humanVerdicts: [] });
  });
}, { needs: ["runs", "definitions"] });

function lineOf(nodeId: string, station: string): LineBody {
  return {
    entry: nodeId,
    exit: "done",
    args: {},
    nodes: [{ id: nodeId, station }, { id: "note" }, { id: "done" }],
    edges: [
      { from: "note", to: "done", on: "success" },
      { from: nodeId, to: "done", on: "approved" },
      { from: nodeId, to: "done", on: "changes_requested" },
    ],
  };
}
