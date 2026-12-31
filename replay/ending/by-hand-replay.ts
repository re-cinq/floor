// One replay of a start by hand: the run has walked to where the model begins, and each step is a call of the run store followed by the floor's loop.
import { Refusal } from "@re-cinq/floor-assembly-lines";
import { SUBJECT_ARGS, endingLines } from "./lines.js";
import { PERSON, REPO, RUN, putLines, reportOnOpenRun, runLoop, stateOf, walkFacts, type Harness } from "./world.js";

export type HeldRun = [string, string, "open" | { settled: string }];

export interface Given {
  run: HeldRun[];
  runAbout: [string, string][];
  handAtExitLeft: string[];
  reopenLeft: string[];
}

export class ByHandReplay {
  private runId = "";
  private handAtExitLeft: string[];
  private reopenLeft: string[];
  private readonly handAtExit: [string, string][] = [];

  private constructor(private readonly harness: Harness, private readonly given: Given) {
    this.handAtExitLeft = given.handAtExitLeft;
    this.reopenLeft = given.reopenLeft;
  }

  static async open(harness: Harness, given: Given): Promise<ByHandReplay> {
    const replay = new ByHandReplay(harness, given);

    await harness.reset();
    await putLines(harness, endingLines(given.runAbout.length > 0 ? SUBJECT_ARGS : {}));
    await replay.walkTo(given.run[0]!);

    return replay;
  }

  async cancel(): Promise<void> {
    const run = await this.harness.runs().get(this.runId);

    if (run!.finishedAt) return;
    await this.harness.runs().cancel(this.runId, "by hand");
    await runLoop(this.harness);
  }

  /** The model notes what the run was when a person asked for the exit: here that is noted only once the store has refused. */
  async startExitByHand(): Promise<void> {
    const run = await this.harness.runs().get(this.runId);
    const refused = await this.isRefused("done");

    await runLoop(this.harness);
    const state = stateOf(run!);

    if (!refused || state === "open") return;
    this.handAtExitLeft = [];
    this.handAtExit.push([RUN, state.settled]);
  }

  async startSecondByHand(): Promise<void> {
    this.reopenLeft = [];
    await this.harness.runs().openVisitByHand(this.runId, "second", PERSON);
    await runLoop(this.harness);
  }

  async read() {
    return {
      ...(await walkFacts(this.harness, this.runId)),
      runAbout: this.given.runAbout,
      handAtExitLeft: this.handAtExitLeft,
      handAtExit: this.handAtExit,
      reopenLeft: this.reopenLeft,
    };
  }

  private async isRefused(nodeId: string): Promise<boolean> {
    return this.harness.runs().openVisitByHand(this.runId, nodeId, PERSON).then(
      () => false,
      (error: unknown) => error instanceof Refusal,
    );
  }

  private async walkTo([, lineId, state]: HeldRun): Promise<void> {
    const about = this.given.runAbout.map(([, key]) => ["ticket", { kind: "value" as const, ref: key, by: "start" }]);
    const { run } = await this.harness.runs().start({ lineId, repo: REPO, startItems: Object.fromEntries(about) });

    this.runId = run.id;
    await runLoop(this.harness);
    if (state === "open") return;
    await reportOnOpenRun(this.harness, run.id, "first", "success");
    await reportOnOpenRun(this.harness, run.id, "second", "success");
  }
}
