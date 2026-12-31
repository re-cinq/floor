// One replay of a run that waits for a person: each start by hand is an event posted and handled by the floor's loop, and what the store refused is read off that event.
import type { FloorEvent } from "../../packages/store/src/events.js";
import type { LineBody } from "../../packages/store/src/types.js";
import { PERSON, REPO, RUN, callOf, openVisitAt, putLines, reportOnOpenRun, runLoop, walkFacts, type Harness } from "./world.js";

export type Call = { stationRun: [string, string, number] };

const APPROVAL: LineBody = {
  entry: "first",
  exit: "done",
  args: {},
  nodes: [{ id: "first", station: "first" }, { id: "reviewer", station: "reviewer" }, { id: "second", station: "second" }, { id: "done" }],
  edges: [
    { from: "first", to: "reviewer", on: "success" },
    { from: "reviewer", to: "second", on: "success" },
    { from: "second", to: "done", on: "success" },
  ],
};

export class RefusedByHandReplay {
  private runId = "";
  private readonly found: [Call, string][] = [];
  private readonly posted: { station: string; eventId: string }[] = [];

  private constructor(private readonly harness: Harness, private handLeft: string[]) {}

  /** A world with no first visit begins its walk at the reviewer, and nothing in it has produced the draft. */
  static async open(harness: Harness, handLeft: string[], entry: string): Promise<RefusedByHandReplay> {
    const replay = new RefusedByHandReplay(harness, handLeft);

    await harness.reset();
    await putLines(harness, { approval: { ...APPROVAL, entry } });
    const { run } = await harness.runs().start({ lineId: "approval", repo: REPO, startItems: {} });

    replay.runId = run.id;
    await runLoop(harness);
    await reportOnOpenRun(harness, run.id, "first", "success");

    return replay;
  }

  async startByHand(station: string): Promise<void> {
    const reviewing = await openVisitAt(this.harness, this.runId, "reviewer");
    const run = await this.harness.runs().get(this.runId);

    if (run!.finishedAt || !reviewing) return;
    const { id } = await this.harness.events().enqueue({ name: `node.${station}.start`, payload: { runId: this.runId, requestedBy: PERSON } });

    this.posted.push({ station, eventId: id });
    this.found.push([callOf(reviewing) as Call, station]);
    this.handLeft = this.handLeft.filter((left) => left !== station);
    await runLoop(this.harness);
  }

  report(nodeId: string, outcome: string): Promise<void> {
    return reportOnOpenRun(this.harness, this.runId, nodeId, outcome);
  }

  async cancel(): Promise<void> {
    const run = await this.harness.runs().get(this.runId);

    if (run!.finishedAt) return;
    await this.harness.runs().cancel(this.runId, "by hand");
    await runLoop(this.harness);
  }

  async read() {
    const events = await this.harness.events().listByRun(this.runId);
    const handled = await Promise.all(this.posted.map(async ({ station, eventId }) => ({ station, event: (await this.harness.events().get(eventId))! })));

    return {
      ...(await walkFacts(this.harness, this.runId)),
      runEvent: events.filter(isRunEvent).map((event) => [RUN, runEventOf(event)]),
      visitDispatch: await this.visitsOf(events.filter((event) => event.name === "station_run.dispatch"), standingOf),
      visitAbort: (await this.visitsOf(events.filter((event) => event.name === "station_run.abort"), () => "")).map(([call]) => call),
      routingHandLeft: this.handLeft,
      routingHandRefused: handled.filter(({ event }) => isRefusedForNeed(event)).map(({ station }) => [RUN, station]),
      routingHandFound: this.found,
    };
  }

  private async visitsOf(events: FloorEvent[], said: (event: FloorEvent) => string) {
    const visits = await this.harness.runs().visits(this.runId);
    const calls = new Map(visits.map((visit) => [visit.id, callOf(visit)]));

    return events.map((event) => [calls.get((event.payload as { visitId: string }).visitId)!, said(event)]);
  }
}

const isRunEvent = ({ name }: FloorEvent) => name.startsWith("internal.run.");

function runEventOf({ name, payload }: FloorEvent) {
  const kind = name.slice("internal.run.".length);

  return kind === "settled" ? { settledEvent: (payload as { outcome: string }).outcome } : kind;
}

function standingOf({ droppedAt, claimedAt }: FloorEvent): string {
  if (droppedAt) return "dropped";

  return claimedAt ? "claimed" : "queued";
}

const isRefusedForNeed = ({ deadAt, lastError }: FloorEvent) => deadAt !== null && lastError!.includes("missing required need");
