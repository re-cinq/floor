// One replay of viewers of one run: each step is something a viewer, the run or the floor does, and nothing here decides how the floor answers.
import type { Run } from "@floor/store";
import { SERVICE_TOKEN } from "../../apps/api/src/test-server.js";
import { mintVisitToken } from "../../apps/api/src/visit-token.js";
import { missingFacts } from "../costs/missing-facts.js";
import { stopFacts } from "../dispatch/stop-facts.js";
import { queueFacts } from "../ending/queue-facts.js";
import { RUN, reportOnOpenRun, runLoop, stateOf, walkFacts } from "../ending/world.js";
import { TOO_MANY } from "../../apps/api/src/live/live-socket.js";
import { ReplayedLiveFloor, VISIT_SECRET } from "./floor.js";
import { entryTerm } from "./following-replay.js";
import { Viewer } from "./viewer.js";
import { reopenRun, settleRun, startRun, type WalkedTo } from "./world.js";

const PATIENCE = 20;
const NORMAL_CLOSE = 1000;
const MINUTE_MS = 60_000;
const WAIT_MS = 2000;
const NOWHERE = "00000000-0000-0000-0000-000000000000";

export type Dial = [string, string, string | { watchedRun: string }, string | { afterEntry: number }];
export type Socketed = [string, string, number, string | { closedWith: number }];

export interface Given {
  run: [string, string, string | { settled: string }][];
  visit: [{ stationRun: [string, string, number] }, string][];
  liveDial: Dial[];
  liveSocket: Socketed[];
  liveSlow: string[];
  liveSilent: string[];
  liveLoud: string[];
  liveMishapLeft: string[];
  liveLateReportLeft: unknown[];
}

const TOKENS: Record<string, () => string> = {
  service: () => SERVICE_TOKEN,
  nobody: () => "",
  visitToken: () => mintVisitToken(NOWHERE, new Date(Date.now() + MINUTE_MS), VISIT_SECRET),
};

const AFTERS: Record<string, string> = Object.fromEntries([["notWhole", "1.5"], ["empty", ""]]);

export class LiveReplay {
  private runId = "";
  private readonly viewers = new Map<string, Viewer>();
  private readonly connections: Viewer[] = [];
  private dials: Dial[];
  private readonly asked: Dial[] = [];
  private slow: string[];
  private silent: string[];
  private loud: string[];
  private mishaps: string[];
  private lateReportLeft: unknown[];

  private constructor(
    private readonly floor: ReplayedLiveFloor,
    private readonly given: Given,
  ) {
    this.dials = given.liveDial;
    this.slow = given.liveSlow;
    this.silent = given.liveSilent;
    this.loud = given.liveLoud;
    this.mishaps = given.liveMishapLeft;
    this.lateReportLeft = given.liveLateReportLeft;
  }

  static async open(given: Given): Promise<LiveReplay> {
    const replay = new LiveReplay(await ReplayedLiveFloor.open(), given);

    await replay.makeTheStart();

    return replay;
  }

  async close(): Promise<void> {
    this.connections.forEach((viewer) => viewer.socket.terminate());
    await this.floor.close();
  }

  async dial(name: string): Promise<void> {
    const dial = this.dials.find(([viewer]) => viewer === name);

    if (!dial) return;
    this.dials = this.dials.filter((left) => left !== dial);
    this.asked.push(dial);
    const [, caller, target, after] = dial;
    const runId = typeof target === "string" ? NOWHERE : this.runId;

    await this.connect(name, typeof after === "string" ? AFTERS[after]! : String(after.afterEntry), { token: TOKENS[caller]!(), runId });
  }

  async readRun(name: string): Promise<void> {
    const viewer = this.viewers.get(name);

    if (!viewer?.isBeingRead || !viewer.isOpen) return;
    viewer.letRead();
    await this.until(() => this.floor.journalReads.length > 0 || viewer.code !== undefined);
  }

  /** The read in flight finds an entry under the next number, and sends it. */
  async sendEntry(name: string): Promise<void> {
    const viewer = this.viewers.get(name);

    if (!viewer?.isOpen || !(await this.waits(viewer))) return;
    const sent = viewer.entries.length;

    this.floor.journalReads.shift()!.release();
    await this.until(() => viewer.entries.length > sent || viewer.code !== undefined);
    await viewer.caughtUpWithServer();
  }

  /** The reads in flight find nothing past what the viewer was sent, so the floor does what it does at the end. */
  async readPastTheEnd(name: string): Promise<void> {
    const viewer = this.viewers.get(name);

    if (!viewer || viewer.refusal || viewer.code !== undefined) return;
    if (viewer.isOpen && (await this.waits(viewer))) return;
    await this.drain();
    await viewer.caughtUpWithServer();
  }

  /** A viewer comes back with the last number it saw. */
  async comeBack(name: string, cursor: number): Promise<void> {
    const viewer = this.viewers.get(name);

    if (viewer?.isLost && viewer.cursor === cursor) await this.connectAgain(name, cursor);
  }

  async connectAfterSettling(name: string, cursor: number): Promise<void> {
    const viewer = this.viewers.get(name);

    if (viewer?.code === NORMAL_CLOSE && viewer.cursor === cursor) await this.connectAgain(name, cursor);
  }

  async sweep(): Promise<void> {
    if (this.lateReportLeft.length === 0) return;
    this.lateReportLeft = [];
    await this.floor.sweepADayLater();
  }

  async report(outcome: string): Promise<void> {
    await reportOnOpenRun(this.floor.harness, this.runId, "second", outcome);
    await this.floor.settle();
  }

  async cancel(): Promise<void> {
    const runs = this.floor.harness.runs();
    const run = await runs.get(this.runId);

    if (run!.finishedAt) return;
    await runs.cancel(this.runId, "no longer wanted");
    await runLoop(this.floor.harness);
    await this.floor.settle();
  }

  async stopFloor(): Promise<void> {
    const open = [...this.viewers.values()].filter((viewer) => viewer.isOpen);

    if (open.length === 0 || !this.takeMishap("floorStops")) return;
    await this.floor.restart();
    await Promise.all(open.map((viewer) => viewer.closed));
    await this.drain();
  }

  async failRead(name: string): Promise<void> {
    const viewer = this.viewers.get(name);

    if (!viewer?.isOpen || !this.takeMishap("readFails")) return;
    await this.until(() => this.floor.journalReads.length > 0);
    this.floor.journalReads.shift()!.fail();
    await viewer.closed;
    await this.drain();
  }

  /** The floor's socket to the viewer takes nothing on, as when the viewer reads too slowly, while an entry waits. */
  async readSlowly(name: string): Promise<void> {
    const viewer = this.viewers.get(name);

    if (!viewer?.isOpen || !this.slow.includes(name) || !(await this.waits(viewer))) return;
    this.slow = this.slow.filter((slow) => slow !== name);
    this.socketOf(viewer).cork();
    this.floor.ping();
    this.floor.journalReads.shift()!.release();
    await viewer.closed;
    await this.drain();
  }

  async sayTooMuch(name: string): Promise<void> {
    const viewer = this.viewers.get(name);

    if (!viewer?.isOpen || !this.loud.includes(name)) return;
    this.loud = this.loud.filter((loud) => loud !== name);
    await viewer.sayTooMuch();
    await this.drain();
  }

  async leavePingUnanswered(name: string): Promise<void> {
    const viewer = this.viewers.get(name);

    if (!viewer?.isOpen || !this.silent.includes(name)) return;
    this.silent = this.silent.filter((silent) => silent !== name);
    this.floor.ping();
    await viewer.caughtUpWithServer();
    this.floor.ping();
    await viewer.closed;
    await this.drain();
  }

  async read() {
    return { ...(await this.runFacts()), ...this.viewerFacts(), ...this.mishapFacts() };
  }

  private async runFacts() {
    const { harness } = this.floor;
    const journal = await this.floor.journal(this.runId);
    const run = (await harness.runs().get(this.runId))!;
    const visits = await harness.runs().visits(this.runId);
    const { visitAbort, runEvent } = await queueFacts(harness, this.runId);

    return {
      ...(await walkFacts(harness, this.runId)),
      visitAbort,
      runEvent,
      ...stopFacts(RUN, run),
      costMissing: await missingFacts(harness, visits),
      runAbout: [[RUN, "one"]],
      journalled: journal.map((entry) => [RUN, entry.seq, entryTerm(entry)]),
      journalOutcome: journal.flatMap((entry) => (entry.kind === "run_settled" ? [[RUN, entry.seq, stateOf(entry.run)]] : [])),
    };
  }

  private viewerFacts() {
    const viewers = [...this.viewers.values()];
    const served = viewers.filter((viewer) => !viewer.refusal);
    const refused = viewers.filter((viewer) => viewer.refusal);
    const sent = this.connections.flatMap(({ name, entries }) => entries.map((frame) => ({ name, frame })));

    return {
      liveCaughtUp: served.filter((viewer) => viewer.caughtUp).map(({ name }) => name),
      liveSocket: served.map((viewer) => [viewer.name, RUN, viewer.cursor, viewer.standing]),
      liveRefused: refused.map((viewer) => [viewer.name, viewer.refusal!.code]),
      liveFullWith: refused.filter((viewer) => viewer.refusal!.code === TOO_MANY.code).map((viewer) => [viewer.name, viewer.refusal!.fullWith]),
      liveFresh: this.fresh(),
      liveGot: sent.map(({ name, frame }) => [name, frame.seq]),
      liveSettledFrame: sent.filter(({ frame }) => frame.type === "run_settled").map(({ name, frame }) => [name, frame.seq, stateOf(frame.run as Run)]),
    };
  }

  private mishapFacts() {
    return {
      liveDial: this.dials,
      liveAsked: this.asked,
      liveSlow: this.slow,
      liveSilent: this.silent,
      liveLoud: this.loud,
      liveMishapLeft: this.mishaps,
      liveLateReportLeft: this.lateReportLeft,
      liveListening: this.floor.listens ? ["near"] : [],
    };
  }

  /** One for each connection that was read and sent nothing, until one of the viewer's is sent an entry. */
  private fresh(): string[] {
    return [...this.viewers.keys()].flatMap((name) => unsentReads(this.connections.filter((viewer) => viewer.name === name)).map(() => name));
  }

  private async makeTheStart(): Promise<void> {
    const walkedTo = walkedToOf(this.given);

    this.runId = await startRun(this.floor);
    await settleRun(this.floor, this.runId, walkedTo);
    const closed = this.given.liveSocket.filter(([, , , standing]) => typeof standing !== "string");

    for (const [name, , cursor] of closed) await this.join(name, cursor);
    if (walkedTo.reopened) await reopenRun(this.floor, this.runId);

    for (const [name, , cursor, standing] of this.given.liveSocket) {
      if (standing === "following") await this.join(name, cursor);
      if (standing === "replaying") await this.begin(name, cursor);
    }
  }

  /** A viewer that has seen every entry: it connects with that cursor and is told caught_up. */
  private async join(name: string, cursor: number): Promise<void> {
    await this.begin(name, cursor);
    await this.readPastTheEnd(name);
    this.viewers.get(name)!.forgetRead();
  }

  /** A viewer whose run has been read and whose replay from the cursor has not given it anything yet. */
  private async begin(name: string, cursor: number): Promise<void> {
    await this.connectAgain(name, cursor);
    await this.readRun(name);
  }

  private connectAgain(name: string, cursor: number): Promise<void> {
    return this.connect(name, String(cursor), { token: SERVICE_TOKEN, runId: this.runId });
  }

  private async connect(name: string, after: string, { token, runId }: { token: string; runId: string }): Promise<void> {
    const url = `${this.floor.url}/assembly-runs/${runId}/live?after=${after}`;
    const viewer = new Viewer(name, Number(after), { url, token, answersPings: !this.given.liveSilent.includes(name) });
    const [reads, fullWith] = [this.floor.runReads.length, this.watching()];

    this.viewers.set(name, viewer);
    this.connections.push(viewer);
    await viewer.opened();
    await this.until(() => this.floor.runReads.length > reads || viewer.code !== undefined);
    viewer.holdRead(this.floor.runReads.splice(reads)[0]);
    if (runId === NOWHERE) await this.readNoRun(viewer);
    if (viewer.code !== undefined) viewer.refuse({ code: viewer.code, fullWith });
    await this.floor.settle();
  }

  private watching(): number {
    return [...this.viewers.values()].filter((viewer) => viewer.isOpen).length;
  }

  /** The model closes a caller that names no run in one step, so the read that finds nothing is not held. */
  private async readNoRun(viewer: Viewer): Promise<void> {
    viewer.letRead();
    await viewer.closed;
  }

  /** Whether an entry waits for the viewer, with the floor's read of it in flight. */
  private async waits(viewer: Viewer): Promise<boolean> {
    const journal = await this.floor.journal(this.runId);

    return !viewer.isBeingRead && this.floor.journalReads.length > 0 && viewer.cursor < journal.length;
  }

  private async drain(): Promise<void> {
    while (this.floor.journalReads.length > 0) {
      this.floor.journalReads.shift()!.release();
      await this.floor.settle();
    }
  }

  private takeMishap(mishap: string): boolean {
    if (!this.mishaps.includes(mishap)) return false;
    this.mishaps = this.mishaps.filter((left) => left !== mishap);

    return true;
  }

  private socketOf(viewer: Viewer) {
    return this.floor.sockets.get(viewer.localPort)!;
  }

  private async until(reached: () => boolean): Promise<void> {
    for (let turn = 0; turn < PATIENCE && !reached(); turn += 1) await this.floor.settle();
    const deadline = Date.now() + WAIT_MS;

    while (!reached() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 1));
  }

}

/** The connections read since the last one that was sent an entry. */
function unsentReads(connections: Viewer[]): Viewer[] {
  const lastSent = connections.findLastIndex((viewer) => viewer.entries.length > 0);

  return connections.slice(lastSent + 1).filter((viewer) => viewer.wasRead && !viewer.refusal);
}

function walkedToOf({ run, visit }: Given): WalkedTo {
  const [[, , state]] = run as [Given["run"][number]];
  const reopened = visit.some(([{ stationRun }]) => stationRun[2] === 2);
  const outcome = typeof state === "string" ? "open" : (state.settled as "success" | "cancelled");

  return { outcome, reopened, secondFailed: visit.some(([, standing]) => standing === "failed") };
}
