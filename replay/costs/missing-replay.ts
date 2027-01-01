// One replay of the sample run at its first visit, an agent's, cancelled or walking on: each step is a call of the run, record or definition store, followed by the floor's loop where the run moves.
import { SUBJECT_ARGS, endingLines } from "../ending/lines.js";
import { PERSON, REPO, callOf, openVisitAt, putLines, reportOnOpenRun, runLoop, stateOf, walkFacts } from "../ending/world.js";
import { costFacts, modelNamed, type CostHarness } from "./missing-facts.js";
import type { Run } from "../../packages/store/src/types.js";
import { refusedFacts } from "../dispatch/stop-facts.js";

export type ModelVisit = { stationRun: [string, string, number] };
export type Call = [ModelVisit, string, string];

export interface Given extends Left {
  run: [string, string, unknown][];
}

interface Left {
  costCallLeft: Call[];
  settledReportLeft: string[];
  costReplayLeft: ModelVisit[];
  costTwinLeft: string[];
}

/** What every start holds of the run: the subject it is about and the draft it was started with. */
const ABOUT: [string, string][] = [["one", "one"]];
const STARTED_WITH: [string, string][] = [["one", "draft"]];
const START_ITEMS = { ticket: { kind: "value" as const, ref: "one", by: "start" }, draft: { kind: "value" as const, ref: "text", by: "start" } };
const TWIN_ID = "a-twin";

const settledAs = (run: Run) => (stateOf(run) as { settled: string }).settled;

export class MissingReplay {
  private runId = "";
  private left: Left;
  private twins: string[] = [];
  private readonly reportedOnSettled: [ModelVisit, string][] = [];
  private reopenLeft = ["one"];
  private readonly isWalking: boolean;

  private constructor(private readonly harness: CostHarness, { run, ...left }: Given) {
    this.left = left;
    this.isWalking = run.some(([, , state]) => state === "open");
  }

  static async open(harness: CostHarness, given: Given): Promise<MissingReplay> {
    const replay = new MissingReplay(harness, given);

    await harness.reset();
    await putLines(harness, endingLines(SUBJECT_ARGS));
    await replay.walkToFirst();

    return replay;
  }

  async report(node: string, outcome: string): Promise<void> {
    await reportOnOpenRun(this.harness, this.runId, node, outcome);
  }

  async cancel(): Promise<void> {
    const run = await this.harness.runs().get(this.runId);

    if (run!.finishedAt) return;
    await this.harness.runs().cancel(this.runId, "no longer wanted");
    await runLoop(this.harness);
  }

  async startSecondByHand(): Promise<void> {
    const run = await this.harness.runs().get(this.runId);

    if (!run!.finishedAt) return;
    this.reopenLeft = [];
    await this.harness.runs().openVisitByHand(this.runId, "second", PERSON);
    await runLoop(this.harness);
  }

  async reportOnCancelled({ stationRun: [, node] }: ModelVisit, outcome: "success" | "failed"): Promise<void> {
    const run = await this.harness.runs().get(this.runId);
    const visit = await openVisitAt(this.harness, this.runId, node);

    if (!run!.finishedAt || !visit) return;
    const produced: Record<string, string> = node === "first" && outcome === "success" ? { draft: "text" } : {};
    const reported = await this.harness.runs().report(visit.id, { outcome, produced });

    await runLoop(this.harness);
    this.reportedOnSettled.push([callOf(reported) as ModelVisit, settledAs(run!)]);
    this.left = { ...this.left, settledReportLeft: [] };
  }

  async callModel({ stationRun: [, node, round] }: ModelVisit, model: string): Promise<void> {
    const visit = await openVisitAt(this.harness, this.runId, node);

    if (visit?.iteration !== round) return;
    const body = { costUsd: 1, model: modelNamed(model), usage: { input_tokens: 100, output_tokens: 20 } };

    await this.harness.records().append(visit.id, [{ kind: "llm_call", body, occurredAt: new Date() }]);
    this.left = { ...this.left, costCallLeft: [] };
  }

  async replayReport(): Promise<void> {
    const visits = await this.harness.runs().visits(this.runId);
    const first = visits.find((visit) => visit.nodeId === "first" && visit.iteration === 1);

    if (!first?.report || first.report.outcome === "cancelled") return;
    await this.harness.runs().report(first.id, first.report);
    await runLoop(this.harness);
    this.left = { ...this.left, costReplayLeft: [] };
  }

  async putTwin(): Promise<void> {
    const definitions = this.harness.definitions();
    const station = await definitions.latest("station", "first");

    await definitions.put("station", TWIN_ID, station!.body as Parameters<typeof definitions.put>[2]);
    this.twins = ["first"];
    this.left = { ...this.left, costTwinLeft: [] };
  }

  async read() {
    return {
      ...(await walkFacts(this.harness, this.runId)),
      ...(await costFacts(this.harness, this.runId)),
      ...refusedFacts("one", (await this.harness.runs().get(this.runId))!),
      ...this.left,
      runAbout: ABOUT,
      startItem: STARTED_WITH,
      costTwinStation: this.twins,
      reportedOnSettled: this.reportedOnSettled,
      reopenLeft: this.reopenLeft,
    };
  }

  private async walkToFirst(): Promise<void> {
    const { run } = await this.harness.runs().start({ lineId: "sample", repo: REPO, startItems: START_ITEMS });

    this.runId = run.id;
    await runLoop(this.harness);
    if (!this.isWalking) await this.cancel();
  }
}
