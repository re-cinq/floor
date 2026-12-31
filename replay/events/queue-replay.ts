// One replay of an event under the floor's loop: the queue, its clock and what the loop was handed. Each step calls the queue as the loop does, naming no worker, and nothing here decides what the queue answers.
import { WORKER_EVENT_NAMES } from "@re-cinq/floor-assembly-lines";
import { CLAIM_STALE_MS, type FloorEvent } from "../../packages/store/src/events.js";
import type { QueueBackend, ReplayedQueue } from "../event-queues.js";
import { HANDLED_KEY, HANDLING_ERROR, LATE_ERROR, LOOP, REFUSAL, factsOf, isSettled } from "./queue-facts.js";

export type Standing = "dropped" | { eventWaiting: number };

export interface Given {
  key: string;
  standing: Standing;
  lateCallLeft: boolean;
}

export class QueueReplay {
  private clock = new Date("2026-01-01T00:00:00Z");
  private id = "";
  private queued!: ReplayedQueue;
  private lateCallLeft: boolean;
  private handed = false;
  private lastSaid: string | null = null;

  private constructor(private readonly given: Given) {
    this.lateCallLeft = given.lateCallLeft;
  }

  /** The event is dropped, or has already failed as many handlings as the model says it has. */
  static async open(backend: QueueBackend, given: Given): Promise<QueueReplay> {
    const replay = new QueueReplay(given);
    const name = `queue.${given.key}`;

    replay.queued = await backend.empty(() => replay.clock);
    const { queue } = replay.queued;

    replay.id = (await queue.enqueue({ name, payload: {} })).id;

    if (given.standing === "dropped") {
      await queue.dropByName(name);

      return replay;
    }

    for (let attempt = 0; attempt < given.standing.eventWaiting; attempt += 1) {
      await replay.claim();
      await replay.failHandling();
    }

    return replay;
  }

  async claim(): Promise<void> {
    const { availableAt } = await this.event();

    if (availableAt > this.clock) this.clock = availableAt;
    const claimed = await this.queued.queue.claimExcept({ excludedNames: WORKER_EVENT_NAMES, limit: 1, claimedBy: LOOP });

    if (claimed.length > 0) this.handed = true;
  }

  ack(): Promise<void> {
    return this.settle(() => this.queued.queue.ack(this.id));
  }

  failHandling(): Promise<void> {
    return this.handlingFails(HANDLING_ERROR, () => this.queued.queue.fail(this.id, HANDLING_ERROR));
  }

  refuse(): Promise<void> {
    return this.handlingFails(REFUSAL, () => this.queued.queue.deadLetter(this.id, REFUSAL));
  }

  async crash(): Promise<void> {
    if (!this.handed) return;
    this.handed = false;
    this.clock = new Date(this.clock.getTime() + CLAIM_STALE_MS + 1);
  }

  async callLate(): Promise<void> {
    if (!isSettled(await this.event())) return;
    await this.queued.queue.ack(this.id);
    await this.queued.queue.fail(this.id, LATE_ERROR);
    await this.queued.queue.deadLetter(this.id, LATE_ERROR);
    this.lateCallLeft = false;
  }

  async read() {
    const event = await this.event();
    const stale = event.claimedAt !== null && (await this.wouldClaim(event.name));

    return {
      ...factsOf(event, { key: this.given.key, stale, lastSaid: this.lastSaid }),
      lateCallOnSettledLeft: this.lateCallLeft ? [true] : [],
    };
  }

  private async handlingFails(error: string, call: () => Promise<void>): Promise<void> {
    if (this.given.key !== HANDLED_KEY || !this.handed) return;
    this.lastSaid = error;
    await this.settle(call);
  }

  /** The loop calls only for an event it was handed and has not settled. */
  private async settle(call: () => Promise<void>): Promise<void> {
    if (!this.handed) return;
    this.handed = false;
    await call();
  }

  private async event(): Promise<FloorEvent> {
    return (await this.queued.queue.get(this.id))!;
  }

  private async wouldClaim(name: string): Promise<boolean> {
    return (await this.queued.wouldClaim({ names: [name], limit: 1, claimedBy: LOOP })).length > 0;
  }
}
