// One replay of a start: nothing is begun, and each start is a call of the run store followed by the floor's loop.
import type { Item } from "../../packages/store/src/types.js";
import { SUBJECT_ARGS, endingLines } from "./lines.js";
import { REPO, RUN, putLines, runLoop, walkFacts, type Harness } from "./world.js";

export interface Given {
  idleRun: string[];
  oneNodeStart: string[];
  startArrived: string[];
}

export class BeginningReplay {
  private runId?: string;
  private oneNodeStart: string[];
  private startArrived: string[];

  private constructor(private readonly harness: Harness, private readonly given: Given) {
    this.oneNodeStart = given.oneNodeStart;
    this.startArrived = given.startArrived;
  }

  static async open(harness: Harness, given: Given): Promise<BeginningReplay> {
    await harness.reset();
    await putLines(harness, endingLines(given.startArrived.length > 0 ? SUBJECT_ARGS : {}));

    return new BeginningReplay(harness, given);
  }

  async startOneNode(): Promise<void> {
    this.oneNodeStart = [];
    await this.start("single", {});
  }

  async startOnSubject(key: string): Promise<void> {
    this.startArrived = [];
    await this.start("sample", { ticket: { kind: "value", ref: key, by: "start" } });
  }

  async cancel(): Promise<void> {
    const run = await this.harness.runs().get(this.runId!);

    if (run!.finishedAt) return;
    await this.harness.runs().cancel(this.runId!, "by hand");
    await runLoop(this.harness);
  }

  async read() {
    const run = this.runId ? await this.harness.runs().get(this.runId) : null;
    const walked = await walkFacts(this.harness, this.runId);

    return {
      run: walked.run,
      visit: walked.visit,
      idleRun: this.given.idleRun.filter(() => !run),
      runAbout: run?.subjectKey ? [[RUN, subjectOf(run.startItems)]] : [],
      oneNodeStart: this.oneNodeStart,
      startArrived: this.startArrived,
    };
  }

  private async start(lineId: string, startItems: Record<string, Item>): Promise<void> {
    const { run } = await this.harness.runs().start({ lineId, repo: REPO, startItems });

    this.runId = run.id;
    await runLoop(this.harness);
  }
}

const subjectOf = ({ ticket }: Record<string, Item>) => ticket!.ref;
