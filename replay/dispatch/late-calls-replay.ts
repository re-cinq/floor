// One replay of the late calls: the queue, its clock and two replicas of one station. Each step calls the queue and nothing here decides what the queue answers.
import { CLAIM_STALE_MS, type FloorEvent } from "../../packages/store/src/events.js";
import type { QueueBackend, ReplayedQueue } from "../event-queues.js";
import { ATTEMPTS_SPENT, DISPATCH, LAUNCH_ERROR, PERMANENT_ERROR, REPLICAS, STATION_TAG, claimBy, holderOf, isTaken, factsOf } from "./late-calls-facts.js";

const MINUTE_MS = 60_000;

export type Visit = Record<string, unknown>;

export interface Given {
  visit: Visit;
  olderSdk: string[];
  lateCallLeft: boolean;
}

interface Outcome {
  holder: string | null;
  taken: boolean;
  withoutClaim: Set<string>;
}

export class LateCallsReplay {
  private clock = new Date("2026-01-01T00:00:00Z");
  private id = "";
  private queued!: ReplayedQueue;
  private lateCallLeft: boolean;
  private readonly handed = new Set<string>();
  private readonly lost = new Set<string>();
  private readonly working = new Set<string>();
  private readonly ackedWithoutClaim = new Set<string>();
  private readonly failedWithoutClaim = new Set<string>();

  private constructor(private readonly given: Given) {
    this.lateCallLeft = given.lateCallLeft;
  }

  /** The dispatch has already failed every attempt but those the model leaves it. */
  static async open(backend: QueueBackend, given: Given): Promise<LateCallsReplay> {
    const replay = new LateCallsReplay(given);

    replay.queued = await backend.empty(() => replay.clock);
    const { queue } = replay.queued;

    replay.id = (await queue.enqueue({ name: DISPATCH, payload: { visitId: "replayed" }, tags: [STATION_TAG] })).id;

    for (let attempt = 0; attempt < ATTEMPTS_SPENT; attempt += 1) {
      await replay.failOnce();
    }

    return replay;
  }

  async claim(worker: string): Promise<void> {
    const { availableAt } = await this.dispatch();

    if (availableAt > this.clock) this.clock = availableAt;
    const claimed = await this.queued.queue.claim(claimBy(worker));

    if (claimed.length > 0) this.handed.add(worker);
  }

  async handlerStarts(worker: string): Promise<void> {
    if (!(await this.holds(worker))) return;
    this.working.add(worker);
    if (this.renews(worker)) await this.timePasses();
  }

  /** A worker whose renewals are lost has its claim aged by the step that lost them, and the model ages it only once. */
  async claimAges(worker: string): Promise<void> {
    if (!this.lost.has(worker) && (await this.holds(worker))) await this.timePasses();
  }

  async renewalsAreLost(worker: string): Promise<void> {
    if (!this.renews(worker) || !(await this.holds(worker))) return;
    this.lost.add(worker);
    await this.timePasses();
  }

  ack(worker: string): Promise<void> {
    return this.settle(worker, (claimedBy) => this.queued.queue.ack(this.id, claimedBy), this.ackedWithoutClaim);
  }

  failBack(worker: string): Promise<void> {
    return this.settle(worker, (claimedBy) => this.queued.queue.fail(this.id, LAUNCH_ERROR, claimedBy), this.failedWithoutClaim);
  }

  failForGood(worker: string): Promise<void> {
    return this.settle(worker, (claimedBy) => this.queued.queue.deadLetter(this.id, PERMANENT_ERROR, claimedBy), this.failedWithoutClaim);
  }

  async ackDeadDispatch(): Promise<void> {
    if ((await this.dispatch()).deadAt === null) return;
    await this.queued.queue.ack(this.id);
    this.lateCallLeft = false;
  }

  async read() {
    const event = await this.dispatch();
    const stale = holderOf(event) !== null && (await this.queued.wouldClaim(claimBy(REPLICAS[0]))).length > 0;

    return {
      ...factsOf(event, this.given.visit, { stale, working: this.working, ackedWithoutClaim: this.ackedWithoutClaim, failedWithoutClaim: this.failedWithoutClaim }),
      renewalLost: [...this.lost],
      lateCallLeft: this.lateCallLeft ? [true] : [],
    };
  }

  private async failOnce(): Promise<void> {
    await this.queued.queue.claim(claimBy(REPLICAS[0]));
    await this.queued.queue.fail(this.id, LAUNCH_ERROR);
    this.clock = (await this.dispatch()).availableAt;
  }

  private async dispatch(): Promise<FloorEvent> {
    return (await this.queued.queue.get(this.id))!;
  }

  private async holds(worker: string): Promise<boolean> {
    return holderOf(await this.dispatch()) === worker;
  }

  private isOlder(worker: string): boolean {
    return this.given.olderSdk.includes(worker);
  }

  private renews(worker: string): boolean {
    return !this.isOlder(worker) && !this.lost.has(worker);
  }

  /** Longer than a claim stays fresh, a minute at a time, the holder renewing as its kind does. */
  private async timePasses(): Promise<void> {
    for (let minute = 0; minute <= CLAIM_STALE_MS / MINUTE_MS; minute += 1) {
      this.clock = new Date(this.clock.getTime() + MINUTE_MS);
      await this.renewByHolder();
    }
  }

  private async renewByHolder(): Promise<void> {
    const holder = holderOf(await this.dispatch());

    if (holder !== null && this.renews(holder)) await this.queued.queue.renew(this.id, holder);
  }

  /** A worker that names nobody calls only for a dispatch it was given and has not settled, and without the claim only the one late call the model walks, while another holds. */
  private async maySettle(worker: string): Promise<boolean> {
    if (!this.isOlder(worker)) return true;
    const holder = holderOf(await this.dispatch());

    return this.handed.has(worker) && (holder === worker || (holder !== null && this.lateCallLeft));
  }

  /** A call from a worker without the claim that the queue takes is noted. Otherwise the handler is over once its call is taken or another worker holds the dispatch. */
  private async settle(worker: string, call: (claimedBy: string | undefined) => Promise<void>, withoutClaim: Set<string>): Promise<void> {
    if (!(await this.maySettle(worker))) return;
    const before = await this.dispatch();

    await call(this.isOlder(worker) ? undefined : worker);
    const taken = isTaken(before, await this.dispatch());

    this.handed.delete(worker);
    this.conclude(worker, { holder: holderOf(before), taken, withoutClaim });
  }

  private conclude(worker: string, { holder, taken, withoutClaim }: Outcome): void {
    if (taken && holder !== worker) {
      withoutClaim.add(worker);
      this.lateCallLeft = false;

      return;
    }

    if (taken || holder !== null) this.working.delete(worker);
  }
}
