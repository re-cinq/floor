// One replay of the reports of a visit: each is posted to POST /events and walked by the floor's loop, and what the floor answered is noted.
import type { StationBody } from "@floor/store";
import { serviceHeaders, type FloorBackend } from "../blobs/floor.js";
import { WalkedRun, type ModelVisit, type WalkedLine } from "../walked-run.js";

const HTTP_CREATED = 201;
const HTTP_BAD_REQUEST = 400;
const DIFFERENT = "already has a different report";

const serviceStation = (outcomes: string[]): StationBody => ({ kind: "service", outcomes, needs: [], produces: [] });

export const STATIONS: Record<string, WalkedLine> = {
  inspector: { line: "strict", station: "inspector", stationBody: serviceStation(["success", "cancelled"]) },
  plain: { line: "plain", station: "plain", stationBody: serviceStation(["success"]) },
};

/** What a worker posts for each standing of the model; `approved` is the outcome no station here lists. */
export const REPORTS = {
  failed: { outcome: "failed", error: "the handler threw" },
  cancelled: { outcome: "cancelled" },
  unlisted: { outcome: "approved" },
};

export class ReportsReplay {
  private readonly refused: string[] = [];
  private sentAgain = false;

  private constructor(
    private readonly walked: WalkedRun,
    private readonly visit: ModelVisit,
  ) {}

  static async open(backend: FloorBackend, visit: ModelVisit, names: WalkedLine): Promise<ReportsReplay> {
    return new ReportsReplay(await WalkedRun.open(backend, names), visit);
  }

  async report(standing: keyof typeof REPORTS): Promise<void> {
    if ((await this.post(REPORTS[standing])) === HTTP_BAD_REQUEST) this.refused.push(standing);
  }

  async sendAgain(): Promise<void> {
    await this.post(await this.heldReport());
    this.sentAgain = true;
  }

  async sendDifferent(): Promise<void> {
    const { outcome } = await this.heldReport();

    await this.post(outcome === "failed" ? { outcome: "success" } : REPORTS.failed);
  }

  cancelRun(): Promise<void> {
    return this.walked.cancel();
  }

  async read() {
    const reports = await this.walked.eventsNamed("station_run.reported");
    const different = reports.some(({ lastError }) => lastError?.includes(DIFFERENT));

    return {
      ...(await this.walked.facts(this.visit)),
      reportRefused: this.refused.map((standing) => [this.visit, standing]),
      reportSentAgain: this.sentAgain ? [this.visit] : [],
      differentReportRefused: different ? [this.visit] : [],
    };
  }

  private async heldReport() {
    return (await this.walked.floor.deps.runs.visit(this.walked.visitId))!.report!;
  }

  private async post(report: object): Promise<number> {
    const payload = { name: "station_run.reported", payload: { visitId: this.walked.visitId, report } };
    const { statusCode } = await this.walked.floor.server.inject({ method: "POST", url: "/events", headers: serviceHeaders(), payload });

    if (statusCode !== HTTP_CREATED && statusCode !== HTTP_BAD_REQUEST) throw new Error(`POST /events answered ${statusCode}`);
    await this.walked.walk();

    return statusCode;
  }
}
