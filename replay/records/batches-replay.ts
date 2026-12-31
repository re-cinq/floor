// One replay of the records route: one visit, open or reported, and the batches still to post to it with its own token. The floor's answer and its records are read back as they are.
import { isDeepStrictEqual } from "node:util";
import type { LineBody, RecordKind, StationBody } from "@floor/store";
import type { Deps } from "../../apps/api/src/deps.js";
import { MAX_RECORD_BODY_BYTES } from "../../packages/store/src/record-caps.js";
import { visitHeaders, type FloorBackend, type ReplayedFloor } from "../blobs/floor.js";

export type Visit = { stationRun: ["one" | "two", "recorded", number] };
export type BatchName = "sound" | "oversized" | "sinkKind";

export interface Left {
  posts: [Visit, BatchName][];
  malformed: Visit[];
}

const NOW = new Date("2026-01-01T00:00:00Z");
const OVER_THE_CAP = { text: "x".repeat(MAX_RECORD_BODY_BYTES + 1) };
const KINDS: Record<RecordKind, string> = { log: "log", turn: "turn", llm_call: "llmCall", produced: "produced", session: "session", fallback: "fallback" };
const LISTED = 10;

const record = (kind: string, body: object = { costUsd: 1 }) => ({ kind, body, occurredAt: NOW });
const BATCHES: Record<BatchName, object[]> = {
  sound: [record("log"), record("llm_call")],
  oversized: [record("llm_call"), record("turn", OVER_THE_CAP)],
  sinkKind: [record("produced")],
};
const MALFORMED = [record("llm_call"), record("shout")];

export class BatchesReplay {
  private readonly answered: [Visit, BatchName, number][] = [];
  private readonly taken: Visit[] = [];

  private constructor(
    private readonly floor: ReplayedFloor,
    private readonly visit: Visit,
    private readonly visitId: string,
    private left: Left,
  ) {}

  static async open(backend: FloorBackend, [visit, standing]: [Visit, string], left: Left): Promise<BatchesReplay> {
    const floor = await backend.empty(() => NOW, 1);
    const visitId = await openVisit(floor.deps);

    const { runs } = floor.deps;

    if (standing === "succeeded") await runs.report(visitId, { outcome: "success" });

    return new BatchesReplay(floor, visit, visitId, left);
  }

  async post(visit: Visit, batch: BatchName): Promise<void> {
    const status = await this.send(BATCHES[batch]);

    this.answered.push([visit, batch, status]);
    this.left = { ...this.left, posts: this.left.posts.filter((waiting) => !isDeepStrictEqual(waiting, [visit, batch])) };
  }

  async postMalformed(visit: Visit): Promise<void> {
    await this.send(MALFORMED);
    this.taken.push(visit);
    this.left = { ...this.left, malformed: this.left.malformed.filter((waiting) => !isDeepStrictEqual(waiting, visit)) };
  }

  async facts() {
    const kinds = Object.keys(KINDS) as RecordKind[];
    const pages = await Promise.all(kinds.map((kind) => this.floor.deps.records.list(this.visitId, kind, { limit: LISTED })));

    return {
      visit: [[this.visit, await this.standing()]],
      recordOf: pages.flatMap((page, place) => page.items.map(() => [this.visit, KINDS[kinds[place]!]])),
      recordsPostLeft: this.left.posts,
      recordsAnswer: this.answered,
      costBatchLeft: this.left.malformed,
      costBatchTaken: this.taken,
    };
  }

  private async standing(): Promise<string> {
    const stored = await this.floor.deps.runs.visit(this.visitId);
    const outcome = stored?.report?.outcome;

    if (!outcome) return "open";

    return outcome === "success" ? "succeeded" : outcome;
  }

  private async send(records: object[]): Promise<number> {
    const { statusCode } = await this.floor.server.inject({ method: "POST", url: `/station-runs/${this.visitId}/records`, headers: visitHeaders(this.visitId), payload: { records } });

    return statusCode;
  }
}

async function openVisit(deps: Deps): Promise<string> {
  const station: StationBody = { kind: "service", outcomes: ["success"], needs: [], produces: [] };
  const line: LineBody = { entry: "work", exit: "done", args: {}, nodes: [{ id: "work", station: "recorded" }, { id: "done" }], edges: [{ from: "work", to: "done", on: "success" }] };

  await deps.definitions.put("station", "recorded", station);
  await deps.definitions.put("line", "recorded", line);
  const { run } = await deps.runs.start({ lineId: "recorded", repo: "replayed", startItems: {} });

  return (await deps.runs.openVisit(run.id, "work", 1)).visit.id;
}
