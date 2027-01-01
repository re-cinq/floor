// A run of two nodes is cancelled after the first, and a start by hand reopens it at the second with its ack lost. The store cannot tell an ack still pending from one lost, so that is the replay's own flag.
import { CLAIM_STALE_MS, type FloorEvent } from "../../packages/store/src/events.js";
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";
import { eventFacts, visitFacts } from "./hand-start-facts.js";
import { FIRST_START, HAND_START, startTwoNodeRun } from "./hand-start-lines.js";
import { deliver } from "./one-event.js";

export class HandStartReplay {
  private floor!: ReplayedFloor;
  private clock = new Date("2026-01-01T00:00:00Z");
  private runId = "";
  private eventId = "";
  private isLost = false;

  private constructor(private lossLeft: boolean[]) {}

  static async open(backend: FloorBackend, lossLeft: boolean[]): Promise<HandStartReplay> {
    const replay = new HandStartReplay(lossLeft);

    replay.floor = await backend.empty(() => replay.clock);
    await replay.cancelAfterFirst();
    await replay.startByHandWithAckLost();

    return replay;
  }

  async cancel(): Promise<void> {
    await call(this.floor, { method: "POST", url: `/assembly-runs/${this.runId}/cancel`, payload: { reason: "a person gave it up" } });
  }

  async loseAck(): Promise<void> {
    if (this.lossLeft.length === 0) return;
    [this.lossLeft, this.isLost] = [[], true];
  }

  /** The claim of the start by hand grows old, so that it is delivered again. */
  async comeAgain(): Promise<void> {
    this.clock = new Date(this.clock.getTime() + CLAIM_STALE_MS + 1);
  }

  async handleAgain(): Promise<void> {
    await deliver(this.floor, { name: HAND_START });
  }

  async report(outcome: string, round: number): Promise<void> {
    const visit = await this.openVisit("second", round);

    if (visit) await this.floor.runs.report(visit.id, { outcome });
  }

  async facts() {
    const [run, visits, feed, current] = await Promise.all([this.floor.runs.get(this.runId), this.floor.runs.visits(this.runId), this.floor.events.feed({ after: "0", limit: 100 }), this.handStart()]);

    return {
      run: [["one", "sample", run!.outcome === null ? "open" : { settled: run!.outcome }]],
      runAbout: run!.subjectKey === null ? [] : [["one", "one"]],
      ...visitFacts(visits),
      ...eventFacts(feed.items, visits),
      ...this.ackFacts(current),
    };
  }

  private ackFacts({ ackedAt, claimedAt }: FloorEvent) {
    const isStale = claimedAt !== null && this.clock.getTime() - claimedAt.getTime() > CLAIM_STALE_MS;
    const isWaiting = ackedAt === null;

    return {
      handAckLossLeft: this.lossLeft,
      handAckLost: ["one"].filter(() => this.isLost && isWaiting && !isStale),
      reopenLeft: ["one"].filter(() => isWaiting && isStale),
    };
  }

  private async cancelAfterFirst(): Promise<void> {
    this.runId = await startTwoNodeRun(this.floor);
    await deliver(this.floor, { name: FIRST_START });
    await this.floor.runs.report((await this.openVisit("first", 1))!.id, { outcome: "success", produced: { draft: "text" } });
    await this.cancel();
  }

  private async startByHandWithAckLost(): Promise<void> {
    this.eventId = (await this.floor.events.enqueue({ name: HAND_START, payload: { runId: this.runId, requestedBy: "ben" }, runId: this.runId })).id;
    await deliver(this.floor, { name: HAND_START, ackLost: true });
  }

  private async handStart() {
    return (await this.floor.events.get(this.eventId))!;
  }

  private async openVisit(nodeId: string, iteration: number) {
    const visits = await this.floor.runs.visits(this.runId);

    return visits.find((visit) => visit.nodeId === nodeId && visit.iteration === iteration && visit.report === null);
  }
}
