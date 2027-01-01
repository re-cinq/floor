// A run reported on and cancelled, with events of its own, of another run and of none; thirty one days later one pass of a loop that claims nothing reaps.
import { buildLoop } from "../../apps/api/src/engine/loop.js";
import type { FloorEvent } from "../../packages/store/src/events.js";
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";
import { internalKey, standingOf } from "./queue-model.js";
import { REVIEWED, openReviewedRun } from "./reviewed-run.js";

const STARTED_AT = new Date("2026-01-01T00:00:00Z");
const DAY_MS = 86_400_000;
const REAPED_AFTER_DAYS = 31;
const UNHELD_RUN = "00000000-0000-4000-8000-000000000000";
const FOR_RUN = "replay.for-run";
const OUTSIDE = "replay.outside";

export class RetentionReplay {
  private floor!: ReplayedFloor;
  private clock = STARTED_AT;
  private runId = "";
  private visitId = "";
  /** Every event the start queued and what the model calls it, so that one the floor deleted is still asked about. */
  private queued: [string, unknown][] = [];

  static async open(backend: FloorBackend): Promise<RetentionReplay> {
    const replay = new RetentionReplay();

    replay.floor = await backend.empty(() => replay.clock);
    await replay.settleRun();
    await replay.queueOthers();
    await replay.rememberQueued();

    return replay;
  }

  async reap(): Promise<void> {
    this.clock = new Date(STARTED_AT.getTime() + REAPED_AFTER_DAYS * DAY_MS);
    const idle: ReplayedFloor["events"]["claimExcept"] = async () => [];
    const events = Object.create(this.floor.events, { claimExcept: { value: idle } }) as ReplayedFloor["events"];
    const loop = buildLoop({ ...this.floor, events }, "the-retention");

    await loop.pass().finally(() => loop.stop());
  }

  async facts() {
    const [run, visit, events] = await Promise.all([this.floor.runs.get(this.runId), this.floor.runs.visit(this.visitId), Promise.all(this.queued.map(([id]) => this.floor.events.get(id)))]);

    return {
      run: [["one", "sample", run!.outcome === null ? "open" : { settled: run!.outcome }]],
      visit: [[REVIEWED, visit!.report === null ? "open" : "succeeded"]],
      runEvent: events.flatMap((event) => (event?.name.startsWith("internal.run.") ? [internalKey(event, "one").internalAbout] : [])),
      queuedEvent: this.queued.map(([, key], index) => [key, events[index] ? standingOf(events[index]) : "deleted"]),
    };
  }

  private async settleRun(): Promise<void> {
    ({ runId: this.runId, visitId: this.visitId } = await openReviewedRun(this.floor));
    await this.floor.runs.report(this.visitId, { outcome: "success" });
    await this.post(FOR_RUN, this.runId);
    await call(this.floor, { method: "POST", url: `/assembly-runs/${this.runId}/cancel`, payload: { reason: "a person gave it up" } });
  }

  private async queueOthers(): Promise<void> {
    const report = { visitId: this.visitId, report: { outcome: "success" } };

    await call(this.floor, { method: "POST", url: "/events", payload: { name: "station_run.reported", payload: report } });
    await this.post(FOR_RUN, UNHELD_RUN);
    const outside = await this.floor.events.enqueue({ name: OUTSIDE, payload: {} });

    await this.floor.events.ack(outside.id);
  }

  private async rememberQueued(): Promise<void> {
    const feed = await this.floor.events.feed({ after: "0", limit: 50 });

    this.queued = feed.items.flatMap((event) => this.keysOf(event).map((key): [string, unknown] => [event.id, key]));
  }

  private async post(name: string, forRun: string): Promise<void> {
    await call(this.floor, { method: "POST", url: "/events", payload: { name, payload: {}, runId: forRun } });
  }

  private keysOf(event: FloorEvent): unknown[] {
    if (event.name.startsWith("internal.run.")) return [internalKey(event, "one")];
    const named: Record<string, unknown> = {
      [OUTSIDE]: "outside",
      [FOR_RUN]: { postedFor: event.runId === this.runId ? "one" : "two" },
      "station_run.reported": { reportOn: REVIEWED },
    };

    return event.name in named ? [named[event.name]] : this.followUpKeys(event);
  }

  private followUpKeys({ payload }: FloorEvent): unknown[] {
    const { causedBy } = payload as { causedBy?: { visitId: string } };

    return causedBy?.visitId === this.visitId ? [{ causedByVisit: REVIEWED }] : [];
  }
}
