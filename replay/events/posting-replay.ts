// An outside event is posted under one dedupe key, and another with the id of a run, which the cancel route then settles; the queue is read from GET /events.
import { HTTP_CREATED } from "../../apps/api/src/http-status.js";
import type { FloorEvent } from "../../packages/store/src/events.js";
import type { LineBody, StationBody } from "../../packages/store/src/types.js";
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";
import { internalKey, standingOf } from "./queue-model.js";

const OUTSIDE = "replay.outside";
const FOR_RUN = "replay.for-run";
const STATION: StationBody = { kind: "human", outcomes: ["success"], needs: [], produces: [] };
const LINE: LineBody = { entry: "reviewer", exit: "done", args: {}, nodes: [{ id: "reviewer", station: "reviewer" }, { id: "done" }], edges: [{ from: "reviewer", to: "done", on: "success" }] };

export interface Given {
  run: unknown[];
  outsidePostsLeft: number[];
  runPostLeft: boolean[];
}

export class PostingReplay {
  private runId = "";
  private outsideLeft: number[];
  private runLeft: boolean[];

  private constructor(
    private readonly floor: ReplayedFloor,
    given: Given,
  ) {
    this.outsideLeft = given.outsidePostsLeft;
    this.runLeft = given.runPostLeft;
  }

  static async open(backend: FloorBackend, given: Given): Promise<PostingReplay> {
    const replay = new PostingReplay(await backend.empty(() => new Date("2026-01-01T00:00:00Z")), given);

    if (given.run.length > 0) await replay.startRun();

    return replay;
  }

  async postOutside(): Promise<void> {
    const [left = 0] = this.outsideLeft;

    if (left === 0) return;
    if ((await this.post({ name: OUTSIDE, payload: {}, dedupeKey: "one-key" })) === HTTP_CREATED) this.outsideLeft = [left - 1];
  }

  async postForRun(): Promise<void> {
    if ((await this.post({ name: FOR_RUN, payload: {}, runId: this.runId })) === HTTP_CREATED) this.runLeft = [];
  }

  async cancel(): Promise<void> {
    await call(this.floor, { method: "POST", url: `/assembly-runs/${this.runId}/cancel`, payload: { reason: "a person gave it up" } });
  }

  async facts() {
    const feed = await this.floor.events.feed({ after: "0", limit: 50 });
    const queued = feed.items;
    const run = this.runId ? await this.floor.runs.get(this.runId) : null;

    return {
      run: run ? [["one", "sample", run.outcome === null ? "open" : { settled: run.outcome }]] : [],
      runEvent: queued.filter(isInternal).map((event) => internalKey(event, "one").internalAbout),
      queuedEvent: queued.flatMap((event) => keysOf(event).map((key) => [key, standingOf(event)])),
      outsidePostsLeft: this.outsideLeft,
      runPostLeft: this.runLeft,
    };
  }

  private async startRun(): Promise<void> {
    await this.floor.definitions.put("station", "reviewer", STATION);
    await this.floor.definitions.put("line", "sample", LINE);
    this.runId = (await this.floor.runs.start({ lineId: "sample", repo: "o/r", startItems: {} })).run.id;
  }

  private async post(payload: Record<string, unknown>): Promise<number> {
    return (await call(this.floor, { method: "POST", url: "/events", payload })).statusCode;
  }
}

function isInternal(event: FloorEvent): boolean {
  return event.name.startsWith("internal.run.");
}

/** The start of the entry node is queued too, which the model has no key for. */
function keysOf(event: FloorEvent): unknown[] {
  if (event.name === OUTSIDE) return ["outside"];
  if (event.name === FOR_RUN) return [{ postedFor: "one" }];

  return isInternal(event) ? [internalKey(event, "one")] : [];
}
