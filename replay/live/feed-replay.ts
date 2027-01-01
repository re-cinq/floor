// One replay of viewers that ask for the feed of one run: each step is something a viewer or the database does, and nothing here decides how the floor answers.
import type { Run } from "@floor/store";
import { stateOf } from "../ending/world.js";
import { TOO_MANY } from "../../apps/api/src/live/live-socket.js";
import { openFeedFloor, type FeedFloor } from "./feed-floor.js";
import { entryTerm } from "./following-replay.js";
import { stopFacts } from "../dispatch/stop-facts.js";
import type { ListeningBackend } from "./feed-listening.js";
import { Viewing } from "./feed-viewer.js";

const RUN = "one";

export type Dial = [string, string, { watchedRun: string }, { afterEntry: number }];

export interface Given {
  liveDial: Dial[];
  liveLeaveLeft: string[];
  liveMishapLeft: string[];
}

export class FeedReplay {
  private readonly viewings = new Map<string, Viewing>();
  private readonly connections: Viewing[] = [];
  private dials: Dial[];
  private readonly asked: Dial[] = [];
  private leavers: string[];

  private constructor(
    private readonly floor: FeedFloor,
    private readonly given: Given,
  ) {
    this.dials = given.liveDial;
    this.leavers = given.liveLeaveLeft;
  }

  static async open(backend: ListeningBackend, given: Given): Promise<FeedReplay> {
    return new FeedReplay(await openFeedFloor(backend), given);
  }

  close(): Promise<void> {
    return this.floor.close();
  }

  async dial(viewer: string, after: number): Promise<void> {
    const dial = this.dials.find(([name]) => name === viewer);

    if (!dial) return;
    this.dials = this.dials.filter((left) => left !== dial);
    this.asked.push(dial);
    await this.connect(viewer, after);
  }

  /** Only a viewer that lost its connection comes back, with the last number it saw. */
  async comeBack(viewer: string, cursor: number): Promise<void> {
    if (this.viewings.get(viewer)?.isLost) await this.connect(viewer, cursor);
  }

  private async connect(viewer: string, after: number): Promise<void> {
    const read = this.floor.nextRead();
    const fullWith = this.watching();
    const viewing = new Viewing(viewer, after, { floor: this.floor.server, runId: this.floor.runId, after: String(after) });

    this.viewings.set(viewer, viewing);
    this.connections.push(viewing);
    const answer = await Promise.race([read, viewing.closed]);

    if (typeof answer !== "number") return viewing.holdRead(answer);
    viewing.refuse({ code: answer, fullWith });
    await this.serverHasLetGo();
  }

  async readRun(viewer: string): Promise<void> {
    const viewing = this.beingRead(viewer);

    if (!viewing) return;
    await this.floor.listening.answer();
    await this.letRead(viewing);
  }

  async failToListen(viewer: string): Promise<void> {
    const viewing = this.beingRead(viewer);

    if (!viewing) return;
    await this.floor.listening.refuse();
    await this.letRead(viewing);
    await this.floor.listening.answer();
  }

  async leaveDuringRead(viewer: string): Promise<void> {
    const viewing = this.beingRead(viewer);

    if (!viewing) return;
    this.leavers = this.leavers.filter((name) => name !== viewer);
    await viewing.hangUp();
    await this.serverHasLetGo();
    viewing.letRead();
    await new Promise((resolve) => setImmediate(resolve));
  }

  async letReplayRead(viewer: string): Promise<void> {
    const viewing = this.viewings.get(viewer);

    if (!viewing?.isReplayed) return;
    const next = this.floor.nextReplay();

    viewing.letReplayRead();
    const answer = await Promise.race([next, viewing.closed]);

    if (typeof answer === "number") return this.serverHasLetGo();
    viewing.holdReplay(answer);
    await viewing.caughtUpWithServer();
  }

  async read() {
    const viewings = [...this.viewings.values()];
    const served = viewings.filter((viewing) => !viewing.refusal);
    const refused = viewings.filter((viewing) => viewing.refusal);
    const [outcome, journal, { runEvent }] = await Promise.all([this.floor.runState(), this.floor.journal(), this.floor.queued()]);
    const failed = this.floor.listenFailed();
    const sent = this.connections.flatMap(({ viewer, entries }) => entries.map((frame) => ({ viewer, frame })));
    const settledFrames = sent.filter(({ frame }) => frame.type === "run_settled");

    return {
      run: [[RUN, "sample", outcome ? { settled: outcome } : "open"]],
      runEvent,
      // The run of this world settles by its walk or by a person, so no fail stops it.
      ...stopFacts(RUN, { outcome: outcome ?? null, reason: null }),
      journalled: journal.map((entry) => [RUN, entry.seq, entryTerm(entry)]),
      journalOutcome: journal.flatMap((entry) => (entry.kind === "run_settled" ? [[RUN, entry.seq, stateOf(entry.run)]] : [])),
      liveDial: this.dials,
      liveAsked: this.asked,
      liveSocket: served.map((viewing) => [viewing.viewer, RUN, viewing.cursor, viewing.standing]),
      liveRefused: refused.map((viewing) => [viewing.viewer, viewing.refusal!.code]),
      liveFullWith: refused.filter((viewing) => viewing.refusal!.code === TOO_MANY.code).map((viewing) => [viewing.viewer, viewing.refusal!.fullWith]),
      liveFresh: served.filter((viewing) => viewing.standing === "replaying" && viewing.entries.length === 0).map((viewing) => viewing.viewer),
      liveGot: sent.map(({ viewer, frame }) => [viewer, frame.seq]),
      liveSettledFrame: settledFrames.map(({ viewer, frame }) => [viewer, frame.seq, stateOf(frame.run as Run)]),
      liveLeaveLeft: this.leavers,
      liveMishapLeft: failed ? [] : this.given.liveMishapLeft,
      liveListenFailed: failed ? [true] : [],
      liveListening: this.floor.listens() ? ["near"] : [],
    };
  }

  private beingRead(viewer: string): Viewing | undefined {
    const viewing = this.viewings.get(viewer);

    return viewing?.isBeingRead ? viewing : undefined;
  }

  private watching(): number {
    return [...this.viewings.values()].filter((viewing) => viewing.isThere).length;
  }

  /** Lets the run be read, and waits until the floor reads its journal or ends the connection. */
  private async letRead(viewing: Viewing): Promise<void> {
    const replayed = this.floor.nextReplay();

    viewing.letRead();
    const answer = await Promise.race([replayed, viewing.closed]);

    if (typeof answer === "number") return this.serverHasLetGo();
    viewing.holdReplay(answer);
  }

  private async serverHasLetGo(): Promise<void> {
    while ((await this.openConnections()) > this.watching()) await new Promise((resolve) => setImmediate(resolve));
  }

  private openConnections(): Promise<number> {
    return new Promise((resolve, reject) => this.floor.server.listener.getConnections((error, count) => (error ? reject(error) : resolve(count))));
  }
}
