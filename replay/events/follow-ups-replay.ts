// A report is written with the store's enqueue of what it causes held back, and the step of the model lets it go.
import { vi } from "vitest";
import type { EventQueue, FloorEvent } from "../../packages/store/src/events.js";
import type { FloorBackend, ReplayedFloor } from "../floor.js";
import { internalKey, standingOf } from "./queue-model.js";
import { REVIEWED, openReviewedRun } from "./reviewed-run.js";

export class FollowUpsReplay {
  private runId = "";
  private visitId = "";
  private letGo = () => {};
  private reported: Promise<unknown> = Promise.resolve();

  private constructor(private readonly floor: ReplayedFloor) {}

  static async open(backend: FloorBackend): Promise<FollowUpsReplay> {
    const replay = new FollowUpsReplay(await backend.empty(() => new Date("2026-01-01T00:00:00Z")));

    ({ runId: replay.runId, visitId: replay.visitId } = await openReviewedRun(replay.floor));
    await replay.reportWithEnqueueHeld();

    return replay;
  }

  async enqueueFollowUp(): Promise<void> {
    this.letGo();
    await this.reported;
  }

  async facts() {
    const [run, visit, feed] = await Promise.all([this.floor.runs.get(this.runId), this.floor.runs.visit(this.visitId), this.floor.events.feed({ after: "0", limit: 50 })]);
    const queued = feed.items;
    const internal = queued.filter((event) => event.name.startsWith("internal.run."));

    return {
      run: [["one", "sample", run!.outcome === null ? "open" : { settled: run!.outcome }]],
      visit: [[REVIEWED, visit!.report === null ? "open" : "succeeded"]],
      runEvent: internal.map((event) => internalKey(event, "one").internalAbout),
      queuedEvent: queued.flatMap((event) => this.keysOf(event).map((key) => [key, standingOf(event)])),
    };
  }

  private async reportWithEnqueueHeld(): Promise<void> {
    const queue = Object.getPrototypeOf(this.floor.events) as EventQueue;
    const enqueue = queue.enqueue;
    const gate = new Promise<void>((open) => (this.letGo = open));
    let reached = () => {};
    const held = new Promise<void>((arrive) => (reached = arrive));

    vi.spyOn(queue, "enqueue").mockImplementationOnce(async function (this: EventQueue, input) {
      reached();
      await gate;

      return enqueue.call(this, input);
    });
    this.reported = this.floor.runs.report(this.visitId, { outcome: "success" });
    await held;
  }

  private keysOf(event: FloorEvent): unknown[] {
    if (event.name.startsWith("internal.run.")) return [internalKey(event, "one")];
    const { causedBy } = event.payload as { causedBy?: { visitId: string } };

    return causedBy?.visitId === this.visitId ? [{ causedByVisit: REVIEWED }] : [];
  }
}
