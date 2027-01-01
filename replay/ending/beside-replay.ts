// One replay of a start by hand beside an open visit: the run waits at its second station, and each step is a call of the run store followed by the floor's loop.
import type { Visit } from "../../packages/store/src/types.js";
import { SUBJECT_ARGS, endingLines } from "./lines.js";
import { PERSON, REPO, RUN, callOf, putLines, reportOnOpenRun, runLoop, walkFacts, type Harness } from "./world.js";

export class BesideReplay {
  private handBesideLeft = [RUN];
  /** The visits that were open when a start by hand named another node. */
  private passedOver: Visit[] = [];

  private constructor(private readonly harness: Harness, private readonly runId: string) {}

  static async open(harness: Harness): Promise<BesideReplay> {
    await harness.reset();
    await putLines(harness, endingLines(SUBJECT_ARGS));
    const startItems = { ticket: { kind: "value" as const, ref: "one", by: "start" } };
    const { run } = await harness.runs().start({ lineId: "sample", repo: REPO, startItems });

    await runLoop(harness);
    await reportOnOpenRun(harness, run.id, "first", "success");

    return new BesideReplay(harness, run.id);
  }

  /** A start beside the second station's visit of that iteration; with none open there is no start beside it. */
  async startFirstBeside(iteration: number): Promise<void> {
    const [run, visit] = await Promise.all([this.harness.runs().get(this.runId), this.openVisit("second", iteration)]);

    if (run!.finishedAt || !visit) return;
    await this.harness.runs().openVisitByHand(this.runId, "first", PERSON);
    await runLoop(this.harness);
    this.handBesideLeft = [];
    this.passedOver = [visit];
  }

  async report(nodeId: string, iteration: number, outcome: string): Promise<void> {
    if (!(await this.openVisit(nodeId, iteration))) return;
    await reportOnOpenRun(this.harness, this.runId, nodeId, outcome);
  }

  async cancel(): Promise<void> {
    const run = await this.harness.runs().get(this.runId);

    if (run!.finishedAt) return;
    await this.harness.runs().cancel(this.runId, "by hand");
    await runLoop(this.harness);
  }

  async read() {
    const run = await this.harness.runs().get(this.runId);

    return {
      ...(await walkFacts(this.harness, this.runId)),
      runAbout: run!.subjectKey === "ticket:one" ? [[RUN, "one"]] : [],
      handBesideLeft: this.handBesideLeft,
      passedOver: this.passedOver.map(callOf),
      runRefused: run!.outcome === "error" ? [RUN] : [],
    };
  }

  private async openVisit(nodeId: string, iteration: number): Promise<Visit | undefined> {
    const visits = await this.harness.runs().visits(this.runId);

    return visits.find((visit) => visit.nodeId === nodeId && visit.iteration === iteration && visit.report === null);
  }
}
