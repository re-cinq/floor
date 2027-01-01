// One replay of a schedule named nightly, or of a post with an empty id, on a floor of its own and a clock of the replay's own. The line its tick starts wants an argument the tick lacks, so handling it is refused.
import { Dispatcher } from "../../apps/api/src/engine/dispatcher.js";
import { HTTP_CREATED, HTTP_OK } from "../../apps/api/src/http-status.js";
import { serviceHeaders, type FloorBackend, type ReplayedFloor } from "../blobs/floor.js";
import { SchedulesStore } from "../../packages/store/src/schedules.js";
import type { FloorEvent } from "../../packages/store/src/events.js";
import type { LineBody, StationBody } from "../../packages/store/src/types.js";
import { NIGHTLY, TICK, bodyOf, isCadence, isUnsettled, momentOf, occurrence, standingOf } from "./puts-ticks.js";

const LOOP = "the-loop";
const UNNAMED_ID = "";
const HOURS_PAST_MIDNIGHT_MS = 21_600_000;
const EVERY_EVENT = 50;
const HTTP_BAD_REQUEST = 400;
const STATION: StationBody = { kind: "service", outcomes: ["success"], needs: [], produces: [] };
const REFUSING_LINE: LineBody = {
  start: { on: [TICK], args: {} },
  entry: "work",
  exit: "done",
  args: { topic: { kind: "value" } },
  nodes: [{ id: "work", station: "work" }, { id: "done" }],
  edges: [{ from: "work", to: "done", on: "success" }],
};

export interface Given {
  scheduleUnmade: string[];
  triggerLeft: string[];
}

const scheduleBody = (body: string) => ({ cron: "0 0 * * *", payload: { body } });

export class PutsReplay {
  private floor!: ReplayedFloor;
  private clock = new Date();
  private putFailed: [string, number][] = [];
  private nameRefused: unknown[] = [];
  private unmade: string[];
  private triggerLeft: string[];

  private constructor(given: Given) {
    this.unmade = given.scheduleUnmade;
    this.triggerLeft = given.triggerLeft;
  }

  static async open(backend: FloorBackend, given: Given): Promise<PutsReplay> {
    const replay = new PutsReplay(given);

    replay.floor = await backend.empty(() => replay.clock, 1);
    const { definitions } = replay.floor.deps;

    await definitions.put("station", "work", STATION);
    await definitions.put("line", "digest", REFUSING_LINE);

    return replay;
  }

  async make(): Promise<void> {
    await this.tellTime();
    if ((await this.post(NIGHTLY, "first")) === HTTP_CREATED) this.unmade = [];
  }

  async makeUnnamed(): Promise<void> {
    await this.tellTime();
    const statusCode = await this.post(UNNAMED_ID, "first");

    if (statusCode === HTTP_BAD_REQUEST) this.nameRefused = [true];
    if (statusCode === HTTP_BAD_REQUEST || statusCode === HTTP_CREATED) this.unmade = [];
  }

  /** The put of the new body, which after a put that failed halfway is the same put sent again. */
  async putNewBody(): Promise<void> {
    if (!(await this.kept())) return;
    await this.put("second");
    this.putFailed = [];
  }

  /** The put of the new body on a queue that refuses the one enqueue the put ends with, whose tick names the occurrence that came next. */
  async putHalfway(): Promise<void> {
    const kept = await this.kept();

    if (!kept || bodyOf(kept.body) === "second") return;
    await this.tellTime();
    const { definitions, events } = this.floor.deps;

    const refuse = (tick: Parameters<typeof events.enqueue>[0]) => {
      this.putFailed = [[NIGHTLY, momentOf(tick)]];

      return Promise.reject(new Error("the queue is gone"));
    };

    const refusing = Object.create(events, { enqueue: { value: refuse } }) as typeof events;

    await new SchedulesStore({ definitions, events: refusing, now: () => this.clock }).put(NIGHTLY, scheduleBody("second")).catch(() => undefined);
  }

  // DELETE of a schedule that is gone still drops its unclaimed ticks, which no rule of the model says.
  async remove(): Promise<void> {
    if (await this.kept()) await this.floor.server.inject({ method: "DELETE", url: `/schedules/${NIGHTLY}`, headers: serviceHeaders() });
  }

  async trigger(): Promise<void> {
    await this.tellTime();
    const { statusCode } = await this.floor.server.inject({ method: "POST", url: `/schedules/${NIGHTLY}/trigger`, headers: serviceHeaders() });

    if (statusCode === HTTP_OK) this.triggerLeft = [];
  }

  /** The loop claims whatever is due; an extra tick claimed on the way is given back, as the model claims cadence ticks alone. */
  async claim(moment: number): Promise<void> {
    const tick = await this.tickAt(moment);
    const { events } = this.floor.deps;

    if (!tick || !["pending", "retrying"].includes(standingOf(tick))) return;
    this.clock = tick.availableAt;
    const claimed = await events.claim({ names: [TICK], limit: EVERY_EVENT, claimedBy: LOOP });

    await Promise.all(claimed.filter((event) => !isCadence(event)).map((extra) => events.fail(extra.id, "given back")));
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
    await schedules.enqueueNext(NIGHTLY, occurrence(moment));
    await events.fail(tick.id, "the handler threw");
  }

  async facts() {
    const kept = await Promise.all([NIGHTLY, UNNAMED_ID].map(async (id) => ({ name: id || "unnamed", row: await this.floor.deps.definitions.latest<{ payload: { body: string } }>("schedule", id) })));
    const ticks = await this.ticks();
    const cadence = ticks.filter(isCadence);

    return {
      schedule: kept.flatMap(({ name, row }) => (row ? [[name, bodyOf(row.body)]] : [])),
      scheduleTick: cadence.map((event) => [NIGHTLY, momentOf(event), bodyOf(event), standingOf(event)]),
      scheduleExtraTick: ticks.filter((event) => !isCadence(event) && isUnsettled(event)).map(() => NIGHTLY),
      schedulePutFailed: this.putFailed,
      scheduleNameRefused: this.nameRefused,
      scheduleUnmade: this.unmade,
      triggerLeft: this.triggerLeft,
    };
  }

  private async put(body: string): Promise<void> {
    await this.tellTime();
    await this.floor.server.inject({ method: "PUT", url: `/schedules/${NIGHTLY}`, headers: serviceHeaders(), payload: scheduleBody(body) });
  }

  private async post(id: string, body: string): Promise<number> {
    const { statusCode } = await this.floor.server.inject({ method: "POST", url: "/schedules", headers: serviceHeaders(), payload: { id, ...scheduleBody(body) } });

    return statusCode;
  }

  /** Six hours past the midnight of the last tick the loop has taken, one that a put dropped since included: a tick is claimed no earlier than it is due. */
  private async tellTime(): Promise<void> {
    const taken = (await this.everyTick()).filter((event) => isCadence(event) && standingOf(event) !== "pending");
    const last = Math.max(0, ...taken.map(momentOf));

    this.clock = new Date(occurrence(last).getTime() + HOURS_PAST_MIDNIGHT_MS);
  }

  private kept() {
    return this.floor.deps.definitions.latest<{ payload: { body: string } }>("schedule", NIGHTLY);
  }

  private async ticks(): Promise<FloorEvent[]> {
    return (await this.everyTick()).filter((event) => event.droppedAt === null);
  }

  private async everyTick(): Promise<FloorEvent[]> {
    return (await this.floor.deps.events.feed({ name: TICK, limit: EVERY_EVENT })).items;
  }

  private async tickAt(moment: number): Promise<FloorEvent | undefined> {
    return (await this.ticks()).find((event) => isCadence(event) && momentOf(event) === moment);
  }

  private async claimedTick(moment: number): Promise<FloorEvent | undefined> {
    const tick = await this.tickAt(moment);

    return tick && standingOf(tick) === "claimed" ? tick : undefined;
  }
}
