// One replay of the nightly schedule's first tick, on a floor of its own and a clock of the replay's own. The line the tick starts wants an argument the tick lacks, so handling it is refused.
import { Dispatcher } from "../../apps/api/src/engine/dispatcher.js";
import { workStarted } from "../../apps/api/src/test-fixtures.js";
import { serviceHeaders, visitHeaders, type FloorBackend, type ReplayedFloor } from "../blobs/floor.js";
import type { FloorEvent } from "../../packages/store/src/events.js";
import type { LineBody } from "../../packages/store/src/types.js";

const NAME = "nightly";
const TICK = `schedule.${NAME}.tick`;
const LOOP = "the-loop";
const NOW = new Date("2026-01-01T00:00:00Z");
const DAY_MS = 86_400_000;
const HTTP_BAD_REQUEST = 400;
const REFUSING_LINE: LineBody = {
  start: { on: [TICK], args: {} },
  entry: "work",
  exit: "done",
  args: { topic: { kind: "value" } },
  nodes: [{ id: "work", station: "work" }, { id: "done" }],
  edges: [{ from: "work", to: "done", on: "success" }],
};

export class TicksReplay {
  private refusedKeys: [string, number][] = [];
  private visitId = "";
  private floor!: ReplayedFloor;
  private clock = NOW;

  private constructor(private postLeft: string[]) {}

  static async open(backend: FloorBackend, postLeft: string[]): Promise<TicksReplay> {
    const replay = new TicksReplay(postLeft);

    replay.floor = await backend.empty(() => replay.clock, 1);
    const { definitions, schedules } = replay.floor.deps;

    replay.visitId = (await workStarted(replay.floor.deps)).visitId;
    await definitions.put("line", "digest", REFUSING_LINE);
    await schedules.put(NAME, { cron: "0 0 * * *", payload: { body: "second" } });

    return replay;
  }

  async claim(moment: number): Promise<void> {
    const tick = await this.tickAt(moment);
    const { events } = this.floor.deps;

    if (tick && tick.availableAt > this.clock) this.clock = tick.availableAt;
    await events.claim({ names: [TICK], limit: 1, claimedBy: LOOP });
  }

  async refuse(moment: number): Promise<void> {
    const tick = await this.claimedTick(moment);
    const { runs, events, outside, schedules, clusters } = this.floor.deps;

    if (tick) await new Dispatcher({ runs, events, outside, schedules, clusters, claimedBy: LOOP })["handle"](tick);
  }

  /** The two calls the loop makes for a tick whose handling throws after the next occurrence is enqueued. */
  async failAfterNext(moment: number): Promise<void> {
    const tick = await this.claimedTick(moment);
    const { events, schedules } = this.floor.deps;

    if (!tick) return;
    await schedules.enqueueNext(NAME, occurrence(moment));
    await events.fail(tick.id, "the handler threw");
  }

  // The route refuses the key whether or not a tick holds it; the model speaks of the next occurrence of a tick the queue holds, not yet enqueued.
  async postUnderTickKey(schedule: string, moment: number): Promise<void> {
    if (!(await this.tickAt(moment)) || (await this.tickAt(moment + 1))) return;
    const dedupeKey = `schedule:${schedule}:${occurrence(moment + 1).toISOString()}`;
    const payload = { name: "station_run.reported", payload: { visitId: this.visitId, report: { outcome: "success" } }, dedupeKey };
    const { statusCode } = await this.floor.server.inject({ method: "POST", url: "/events", headers: visitHeaders(this.visitId), payload });

    if (statusCode !== HTTP_BAD_REQUEST) return;
    this.refusedKeys = [...this.refusedKeys, [schedule, moment + 1]];
    this.postLeft = this.postLeft.filter((waiting) => waiting !== schedule);
  }

  // DELETE of a schedule that is gone still drops its unclaimed ticks, which no rule of the model says.
  async remove(): Promise<void> {
    if (await this.kept()) await this.floor.server.inject({ method: "DELETE", url: `/schedules/${NAME}`, headers: serviceHeaders() });
  }

  async facts() {
    const kept = await this.kept();
    const ticks = await this.ticks();

    return {
      schedule: kept ? [[NAME, bodyOf(kept.body)]] : [],
      scheduleTick: ticks.map((event) => [NAME, momentOf(event), bodyOf(event), standingOf(event)]),
      keyPostLeft: this.postLeft,
      tickKeyRefused: this.refusedKeys,
    };
  }

  private kept() {
    const { definitions } = this.floor.deps;

    return definitions.latest<{ payload: { body: string } }>("schedule", NAME);
  }

  private async ticks(): Promise<FloorEvent[]> {
    const { events } = this.floor.deps;
    const page = await events.feed({ name: TICK, limit: 50 });

    return page.items.filter((event) => event.droppedAt === null);
  }

  private async tickAt(moment: number): Promise<FloorEvent | undefined> {
    return (await this.ticks()).find((event) => momentOf(event) === moment);
  }

  private async claimedTick(moment: number): Promise<FloorEvent | undefined> {
    const tick = await this.tickAt(moment);

    return tick && standingOf(tick) === "claimed" ? tick : undefined;
  }
}

function occurrence(moment: number): Date {
  return new Date(NOW.getTime() + moment * DAY_MS);
}

/** The body of a schedule, or of the tick that carries it. */
function bodyOf({ payload }: { payload: unknown }): string {
  return (payload as { body: string }).body;
}

function momentOf({ payload }: FloorEvent): number {
  return (Date.parse((payload as { scheduledFor: string }).scheduledFor) - NOW.getTime()) / DAY_MS;
}

function standingOf(event: FloorEvent): string {
  if (event.ackedAt !== null) return "acked";
  if (event.deadAt !== null) return "dead";
  if (event.claimedAt !== null) return "claimed";

  return event.attempts > 0 ? "retrying" : "pending";
}
