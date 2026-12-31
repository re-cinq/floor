// One replay of the read: an open visit with one log record more than a default page holds. A step reads with each limit that is no whole number above 0, and records 200 only for an answer that holds the default page and its cursor.
import { workStarted } from "../../apps/api/src/test-fixtures.js";
import { HTTP_OK } from "../../apps/api/src/http-status.js";
import { serviceHeaders, type FloorBackend, type ReplayedFloor } from "../blobs/floor.js";

interface Start {
  visit: unknown[];
  recordOf: unknown[];
  recordsZeroLimitLeft: true[];
}

interface Page {
  items?: unknown[];
  nextCursor?: unknown;
}

const NOW = new Date("2026-01-01T00:00:00Z");
const DEFAULT_PAGE = 50;
const BAD_LIMITS = ["0", "-1", "1.5", "abc"];
const VISIT = { stationRun: ["one", "recorded", 1] };
const KIND = "log";

export class RecordsReplay {
  private answers: (number | string)[] = [];

  private constructor(
    private readonly floor: ReplayedFloor,
    private readonly visitId: string,
    private readsLeft: true[],
  ) {}

  static async open(backend: FloorBackend, start: Start): Promise<RecordsReplay> {
    const floor = await backend.empty(() => NOW, 1);
    const { visitId } = await workStarted(floor.deps);
    const records = start.recordOf.flatMap(() => Array.from({ length: DEFAULT_PAGE + 1 }, () => ({ kind: "log" as const, body: {}, occurredAt: NOW })));

    const { deps } = floor;

    await deps.records.append(visitId, records);

    return new RecordsReplay(floor, visitId, start.recordsZeroLimitLeft);
  }

  async read(): Promise<void> {
    const answers = await Promise.all(BAD_LIMITS.map((limit) => this.answerTo(limit)));

    this.answers.push(...new Set(answers));
    this.readsLeft = [];
  }

  async facts() {
    const [visit, held] = await Promise.all([this.floor.deps.runs.visit(this.visitId), this.floor.deps.records.list(this.visitId, KIND, { limit: 1 })]);

    return {
      visit: visit ? [[VISIT, visit.report === null ? "open" : "reported"]] : [],
      recordOf: held.items.map(() => [VISIT, KIND]),
      recordsReadAnswer: this.answers,
      recordsZeroLimitLeft: this.readsLeft,
    };
  }

  private async answerTo(limit: string): Promise<number | string> {
    const { statusCode, result } = await this.floor.server.inject({ method: "GET", url: `/station-runs/${this.visitId}/records?kind=${KIND}&limit=${limit}`, headers: serviceHeaders() });
    const answersAPage = statusCode === HTTP_OK && !isDefaultPage(result as Page);

    return answersAPage ? `200 with another page for limit ${limit}` : statusCode;
  }
}

function isDefaultPage({ items: records = [], nextCursor = null }: Page): boolean {
  return records.length === DEFAULT_PAGE && nextCursor !== null;
}
