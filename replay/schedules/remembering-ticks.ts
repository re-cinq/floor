// The loop's claim and handling of the ticks and of a settled run's event.
import { OutsideEvents } from "@floor/store";
import { Dispatcher } from "../../apps/api/src/engine/dispatcher.js";
import type { FloorEvent } from "../../packages/store/src/events.js";
import type { ReplayedFloor } from "../floor.js";
import type { HeldStart } from "./held-start.js";
import { TICK, isCadence, isUnsettled, momentOf, occurrence, standingOf } from "./puts-ticks.js";
import { SETTLED } from "./remembering-lines.js";

const LOOP = "the-loop";

export class RememberingTicks {
  private clock: Date;

  constructor(
    private readonly floor: ReplayedFloor,
    private readonly held: HeldStart,
    startedAt: Date,
  ) {
    this.clock = startedAt;
  }

  now(): Date {
    return this.clock;
  }

  passTo(moment: Date): void {
    this.clock = moment;
  }

  async queued(): Promise<FloorEvent[]> {
    const feed = await this.floor.events.feed({ name: TICK, limit: 50 });

    return feed.items.filter((event) => event.droppedAt === null);
  }

  async claim(moment: number): Promise<void> {
    const tick = await this.tickAt(moment);

    if (!tick || standingOf(tick) !== "pending") return;
    this.clock = occurrence(moment);
    await this.floor.events.claim({ names: [TICK], limit: 1, claimedBy: LOOP });
  }

  async handleTick(moment: number): Promise<void> {
    const tick = await this.tickAt(moment);

    if (tick && standingOf(tick) === "claimed") await this.handle(tick);
  }

  async handleExtra(): Promise<void> {
    const extra = (await this.queued()).find((event) => !isCadence(event) && isUnsettled(event));

    if (extra) await this.handle(extra);
  }

  async handleSettled(): Promise<void> {
    const settled = (await this.settled()).find(isUnsettled);

    if (settled) await this.handle(settled);
  }

  async settled(): Promise<FloorEvent[]> {
    return (await this.floor.events.feed({ name: SETTLED, limit: 10 })).items;
  }

  private async tickAt(moment: number) {
    return (await this.queued()).find((event) => isCadence(event) && momentOf(event) === moment);
  }

  // The loop handles one event after the other, so while it holds a start it handles no further event.
  private async handle(event: FloorEvent): Promise<void> {
    if (this.held.isHolding) return;
    const { runs, events, definitions, schedules, clusters } = this.floor;
    const outside = new OutsideEvents({ runs, events, definitions });

    await new Dispatcher({ runs, events, outside, schedules, clusters, claimedBy: LOOP })["handle"](event);
  }
}
