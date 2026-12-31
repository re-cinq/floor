// One replay of a viewer of the journal: the run has walked to its end as success, and the viewer has been sent the entries up to it. Each later step is a call of the run store, or the viewer's read of the journal from its cursor.
import type { JournalEntry } from "../../packages/store/src/run-journal.js";
import type { StoreHarnessWith } from "../../packages/store/src/store-harness.fixtures.js";
import { SUBJECT_ARGS, endingLines } from "../ending/lines.js";
import { PERSON, REPO, RUN, callOf, putLines, reportOnOpenRun, runLoop, stateOf, walkFacts, type Harness } from "../ending/world.js";

export type JournalHarness = Harness & StoreHarnessWith<"journal">;

export interface Given {
  runAbout: [string, string][];
  reopenLeft: string[];
  liveCaughtUp: string[];
  liveSocket: [string, string, number, string][];
}

type Told = ReturnType<typeof stateOf>;

const EVERY_ENTRY = 100;

export class FollowingReplay {
  private runId = "";
  private cursor: number;
  private reopenLeft: string[];
  private readonly sent: [string, number][] = [];
  private readonly settledFrames: [string, number, Told][] = [];

  private constructor(private readonly harness: JournalHarness, private readonly given: Given) {
    const [[, , cursor]] = given.liveSocket as [Given["liveSocket"][number]];

    this.cursor = cursor;
    this.reopenLeft = given.reopenLeft;
  }

  static async open(harness: JournalHarness, given: Given): Promise<FollowingReplay> {
    const replay = new FollowingReplay(harness, given);

    await harness.reset();
    await putLines(harness, endingLines(SUBJECT_ARGS));
    await replay.walkToTheEnd();

    return replay;
  }

  async report(outcome: string): Promise<void> {
    await reportOnOpenRun(this.harness, this.runId, "second", outcome);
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

  async readNext(viewer: string): Promise<void> {
    if (!this.given.liveSocket.some(([connected]) => connected === viewer)) return;
    const page = await this.harness.journal().since(this.runId, this.cursor, 1);
    const entry = page!.items.at(0);

    if (!entry) return;
    this.cursor = entry.seq;
    this.sent.push([viewer, entry.seq]);
    if (entry.kind === "run_settled") this.settledFrames.push([viewer, entry.seq, stateOf(entry.run)]);
  }

  async read() {
    const page = await this.harness.journal().since(this.runId, 0, EVERY_ENTRY);
    const settlings = page!.items.flatMap((entry) => (entry.kind === "run_settled" ? [[RUN, entry.seq, stateOf(entry.run)]] : []));

    return {
      ...(await walkFacts(this.harness, this.runId)),
      runAbout: this.given.runAbout,
      reopenLeft: this.reopenLeft,
      liveCaughtUp: this.given.liveCaughtUp,
      liveSocket: this.given.liveSocket.map(([viewer, run, , standing]) => [viewer, run, this.cursor, standing]),
      liveGot: this.sent,
      liveSettledFrame: this.settledFrames,
      journalled: page!.items.map((entry) => [RUN, entry.seq, entryTerm(entry)]),
      journalOutcome: settlings,
    };
  }

  private async walkToTheEnd(): Promise<void> {
    const about = this.given.runAbout.map(([, key]) => ["ticket", { kind: "value" as const, ref: key, by: "start" }]);
    const { run } = await this.harness.runs().start({ lineId: "sample", repo: REPO, startItems: Object.fromEntries(about) });

    this.runId = run.id;
    await runLoop(this.harness);
    await reportOnOpenRun(this.harness, run.id, "first", "success");
    await reportOnOpenRun(this.harness, run.id, "second", "success");
  }
}

const VISIT_ENTRIES = { visit_opened: "entryVisitOpened", visit_claimed: "entryVisitClaimed", visit_gave_up: "entryVisitGaveUp", visit_reported: "entryVisitReported" };

function entryTerm(entry: JournalEntry): string | Record<string, unknown> {
  if ("run" in entry) return entry.kind === "run_settled" ? "runSettled" : "runReopened";

  if (entry.kind === "record") return { entryRecord: [callOf(entry.visit), entry.record.kind] };

  return { [VISIT_ENTRIES[entry.kind]]: callOf(entry.visit) };
}
