// A run of one person's node on a floor of its own: its start event handled with the ack lost or not, a second report posted and handled, and a record appended to the visit.
import { startEventName } from "@re-cinq/floor-assembly-lines";
import { CLAIM_STALE_MS, type FloorEvent } from "../../packages/store/src/events.js";
import type { LineBody, StationBody, Visit } from "../../packages/store/src/types.js";
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";
import { deliver } from "../events/one-event.js";

export type ModelVisit = { stationRun: [string, string, number] };

const REPORTED = "station_run.reported";
const NODE = "reviewer";
const EVERY_ENTRY = 100;
const STATION: StationBody = { kind: "human", outcomes: ["success"], needs: [], produces: [] };
const LINE: LineBody = { entry: NODE, exit: "done", args: {}, nodes: [{ id: NODE, station: NODE }, { id: "done" }], edges: [{ from: NODE, to: "done", on: "success" }] };
const START_NAME = startEventName({ id: NODE, station: NODE });

export class ConcurrencyReplay {
  private clock = new Date("2026-01-01T00:00:00Z");
  private floor!: ReplayedFloor;
  private runId = "";

  private constructor(private readonly visit: ModelVisit) {}

  static async open(backend: FloorBackend, visit: ModelVisit, lateReportLeft: boolean[]): Promise<ConcurrencyReplay> {
    const replay = new ConcurrencyReplay(visit);

    replay.floor = await backend.empty(() => replay.clock);
    await replay.startRun();
    const isReportLate = lateReportLeft.length > 0;

    await deliver(replay.floor, { name: START_NAME, ackLost: !isReportLate });
    if (isReportLate) await replay.reportTwice();

    return replay;
  }

  async redeliverStart(): Promise<void> {
    this.clock = new Date(this.clock.getTime() + CLAIM_STALE_MS + 1);
    await deliver(this.floor, { name: START_NAME });
  }

  async handleLateReport(): Promise<void> {
    await deliver(this.floor, { name: REPORTED });
  }

  async writeEntry(): Promise<void> {
    await this.floor.records.append(await this.visitId(), [{ kind: "log", body: { text: "written" }, occurredAt: this.clock }]);
  }

  async facts() {
    const [run, visits, journal] = await Promise.all([this.floor.runs.get(this.runId), this.floor.runs.visits(this.runId), this.floor.journal.since(this.runId, 0, EVERY_ENTRY)]);

    return {
      run: [["one", "sample", run!.outcome === null ? "open" : { settled: run!.outcome }]],
      visit: visits.map((stored) => [this.visit, standingOf(stored)]),
      journalled: journal!.items.map(({ seq }) => ["one", seq, "written"]),
      ...(await this.eventFacts()),
    };
  }

  private async eventFacts() {
    const [starts, reports] = await Promise.all([this.queued(START_NAME), this.queued(REPORTED)]);
    const turnedAway = reports.filter(({ deadAt, lastError }) => deadAt !== null && lastError?.includes("already has a different report"));

    return {
      startRedeliveryLeft: starts.filter((event) => event.claimedBy !== null && isWaiting(event)).map(() => true),
      lateReportLeft: reports.filter(isWaiting).map(() => true),
      reportTurnedAway: turnedAway.map(() => this.visit),
    };
  }

  private async queued(name: string): Promise<FloorEvent[]> {
    return (await this.floor.events.feed({ name, limit: 10 })).items;
  }

  private async startRun(): Promise<void> {
    await this.floor.definitions.put("station", NODE, STATION);
    await this.floor.definitions.put("line", "sample", LINE);
    this.runId = (await this.floor.runs.start({ lineId: "sample", repo: "o/r", startItems: {} })).run.id;
  }

  private async reportTwice(): Promise<void> {
    const visitId = await this.visitId();

    await this.floor.runs.report(visitId, { outcome: "success" });
    await call(this.floor, { method: "POST", url: "/events", payload: { name: REPORTED, payload: { visitId, report: { outcome: "failed" } } } });
  }

  private async visitId(): Promise<string> {
    return (await this.floor.runs.visits(this.runId))[0]!.id;
  }
}

function isWaiting({ ackedAt, deadAt }: FloorEvent): boolean {
  return ackedAt === null && deadAt === null;
}

function standingOf({ report }: Visit): string {
  if (report === null) return "open";

  return report.outcome === "success" ? "succeeded" : report.outcome;
}
