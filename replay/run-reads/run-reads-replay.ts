// One replay of the list: as many open runs as the start says. A page is read with the limit the model's page stands for; a bad limit counts as 200 only when the answer is the default page, which holds every run and no cursor.
import { workStarted } from "../../apps/api/src/test-fixtures.js";
import { HTTP_OK } from "../../apps/api/src/http-status.js";
import { serviceHeaders, type FloorBackend, type ReplayedFloor } from "../blobs/floor.js";

interface Left {
  listReadLeft: true[];
  listBadLimitLeft: true[];
}

interface Page {
  items?: unknown[];
  nextCursor?: unknown;
}

const NOW = new Date("2026-01-01T00:00:00Z");
const MODEL_PAGE = 2;
const MAX_PAGE = 200;
const BAD_LIMITS = ["-1", "0", "1.5", "abc"];

export class RunReadsReplay {
  private pages: [number, boolean][] = [];
  private answers: (number | string)[] = [];

  private constructor(
    private readonly floor: ReplayedFloor,
    private left: Left,
  ) {}

  static async open(backend: FloorBackend, matches: number, left: Left): Promise<RunReadsReplay> {
    const floor = await backend.empty(() => NOW, 1);

    await workStarted(floor.deps);
    const { deps } = floor;

    await Promise.all(Array.from({ length: matches - 1 }, () => deps.runs.start({ lineId: "line", repo: "r", startItems: {} })));

    return new RunReadsReplay(floor, left);
  }

  async readPage(): Promise<void> {
    const { statusCode, runs, nextCursor } = await this.list(String(MODEL_PAGE));

    if (statusCode === HTTP_OK) this.pages.push([runs.length, nextCursor !== null]);
    this.left = { ...this.left, listReadLeft: [] };
  }

  async askBadLimit(): Promise<void> {
    const answers = await Promise.all(BAD_LIMITS.map((limit) => this.answerTo(limit)));

    this.answers.push(...new Set(answers));
    this.left = { ...this.left, listBadLimitLeft: [] };
  }

  async facts() {
    return { listMatches: [await this.matches()], listPage: this.pages, listAnswered: this.answers, ...this.left };
  }

  private async matches(): Promise<number> {
    const { deps } = this.floor;
    const { items: open } = await deps.runs.list({ open: true }, { limit: MAX_PAGE });

    return open.length;
  }

  private async answerTo(limit: string): Promise<number | string> {
    const { statusCode, runs, nextCursor } = await this.list(limit);
    const isDefaultPage = runs.length === (await this.matches()) && nextCursor === null;

    return statusCode === HTTP_OK && !isDefaultPage ? `200 with ${runs.length} runs for limit ${limit}` : statusCode;
  }

  private async list(limit: string) {
    const { statusCode, result } = await this.floor.server.inject({ method: "GET", url: `/assembly-runs?open=true&limit=${limit}`, headers: serviceHeaders() });
    const { items: runs = [], nextCursor = null } = (result ?? {}) as Page;

    return { statusCode, runs, nextCursor };
  }
}
