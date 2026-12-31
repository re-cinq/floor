// One replay of a visit's report: a floor of its own with one open visit, the posts still to come, and what POST /events answered and queued.
import { isDeepStrictEqual } from "node:util";
import { workStarted } from "../../apps/api/src/test-fixtures.js";
import { HTTP_CREATED } from "../../apps/api/src/http-status.js";
import { serviceHeaders, visitHeaders, type FloorBackend, type ReplayedFloor } from "../blobs/floor.js";

export interface ModelVisit {
  stationRun: [string, string, number];
}

const NOW = new Date("2026-01-01T00:00:00Z");
const UNKNOWN_VISIT = "00000000-0000-4000-8000-000000000000";
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;

export class ReportsReplay {
  private accepted: ModelVisit[] = [];
  private refused: ModelVisit[] = [];
  private keyRefused: ModelVisit[] = [];

  private constructor(
    private readonly floor: ReplayedFloor,
    private readonly visitId: string,
    private readonly open: ModelVisit,
    private left: ModelVisit[],
  ) {}

  static async open(backend: FloorBackend, open: ModelVisit, left: ModelVisit[]): Promise<ReportsReplay> {
    const floor = await backend.empty(() => NOW, 1);
    const { visitId } = await workStarted(floor.deps);

    return new ReportsReplay(floor, visitId, open, left);
  }

  async postReport(call: ModelVisit): Promise<void> {
    const id = isDeepStrictEqual(call, this.open) ? this.visitId : UNKNOWN_VISIT;
    const status = await this.post(visitHeaders(id), { name: "station_run.reported", payload: { visitId: id, report: { outcome: "success" } }, dedupeKey: `station_run.reported:${id}` });

    if (status === HTTP_CREATED) this.accepted = [...this.accepted, call];
    if (status === HTTP_NOT_FOUND) this.refused = [...this.refused, call];
    if (status === HTTP_CREATED || status === HTTP_NOT_FOUND) this.left = this.left.filter((waiting) => !isDeepStrictEqual(waiting, call));
  }

  // The route refuses the key of any visit id; the model speaks of the report of a visit the floor has.
  async askForReportKey(call: ModelVisit): Promise<void> {
    if (!isDeepStrictEqual(call, this.open)) return;
    const status = await this.post(serviceHeaders(), { name: "manual.tick", payload: { visitId: this.visitId }, dedupeKey: `station_run.reported:${this.visitId}` });

    if (status === HTTP_BAD_REQUEST && !this.keyRefused.some((known) => isDeepStrictEqual(known, call))) this.keyRefused = [...this.keyRefused, call];
  }

  async facts() {
    const { runs, events } = this.floor.deps;
    const visit = await runs.visit(this.visitId);
    const queued = await events.feed({ name: "station_run.reported", limit: 50 });

    return {
      visit: [[this.open, visit?.report === null ? "open" : "reported"]],
      reportPostLeft: this.left,
      reportAccepted: this.accepted,
      reportPostRefused: this.refused,
      reportKeyRefused: this.keyRefused,
      queuedEvent: queued.items.map((event) => [{ reportOn: this.visitOf((event.payload as { visitId: string }).visitId) }, { eventWaiting: event.attempts }]),
    };
  }

  private visitOf(visitId: string): ModelVisit | string {
    return visitId === this.visitId ? this.open : visitId;
  }

  private async post(headers: Record<string, string>, payload: { name: string; payload: Record<string, unknown>; dedupeKey: string }): Promise<number> {
    const { statusCode } = await this.floor.server.inject({ method: "POST", url: "/events", headers, payload });

    return statusCode;
  }
}
