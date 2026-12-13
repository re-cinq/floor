import { createHash } from "node:crypto";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { applyCollection, type CollectionOverlay } from "@re-cinq/floor-pipeline";
import type { FloorClient } from "@re-cinq/floor-client";
import type { Item, RecordKind, StationRunRecordView, TokenCounts } from "@re-cinq/floor-contracts";
import type { CellResult } from "../../protocol.js";
import { floorClientOf } from "../floor-client.js";
import { withFilesStored } from "../floor-run-start.js";

type Narrowed = Pick<CollectionOverlay, "agents" | "pipelines">;

const RECORD_KINDS: RecordKind[] = ["log", "turn", "llm_call"];
const RECORDS_PER_PAGE = 500;

/** One cell to run on a cluster: what to apply, what to start the run with, and where its results go. */
export interface ClusterCellStart {
  floor: { url: string; token: string };
  floorName: string;
  clusterId: string;
  overlay: Narrowed;
  lineId: string;
  /** The start items as asked: files are paths, which are stored as blobs before the run starts. */
  asked: Record<string, Item>;
  cell: Pick<CellResult, "task" | "arm" | "replicate" | "permission">;
  fingerprint: Omit<CellResult["fingerprint"], "prompt_sha256" | "cli_version">;
  resultFolder: string;
}

/** Applies the overlay and starts the cell's run on the floor; `stored` settles once the run has ended and `cell.json` and `transcript.jsonl` are written. */
export async function startClusterCell(start: ClusterCellStart): Promise<{ run: string; stored: Promise<void> }> {
  const client = floorClientOf(start.floor);
  const startItems = await withFilesStored(client, start.asked);

  await applyCollection(start.floor, start.overlay);
  const { run } = await client.lines.start(start.lineId, { startItems });

  return { run: run.id, stored: storeClusterCell(client, start, run.id) };
}

async function storeClusterCell(client: FloorClient, start: ClusterCellStart, runId: string): Promise<void> {
  const watch = client.runs.watch(runId);

  await watch.ended;
  const [visit] = await client.stationRuns.list({ run: runId });

  enforce(visit?.report, `run ${runId} ended without a report`);
  const records = await recordsOf(client, visit.id);
  const calls = records.filter(({ kind }) => kind === "llm_call").map(({ body }) => body as LlmCall);
  const { report } = visit;
  const { agents } = start.overlay;
  const [agent] = [...agents.values()];
  const prompt = agent?.settings.prompt ?? "";
  const result: CellResult = {
    ...start.cell,
    fingerprint: { ...start.fingerprint, prompt_sha256: createHash("sha256").update(prompt).digest("hex"), cli_version: `cluster:${start.clusterId}` },
    state: "done",
    outcome: report.outcome,
    produced: Object.keys(report.produced ?? {}).map((name) => ({ name, found: true })),
    exit_code: null,
    ...costOf(calls),
    turns: calls.reduce((sum, { turns = 0 }) => sum + turns, 0),
    tokens: tokensOf(calls),
    wall_ms: Date.parse(visit.finishedAt ?? visit.openedAt) - Date.parse(visit.openedAt),
    started_at: visit.openedAt,
    runs_on: { floor: start.floorName, cluster: start.clusterId, run: runId, visit: visit.id },
  };

  writeCellFiles(start.resultFolder, result, records);
}

interface LlmCall {
  costUsd?: number;
  turns?: number;
  usage?: TokenCounts;
}

async function recordsOf(client: FloorClient, visitId: string): Promise<StationRunRecordView[]> {
  const pages = await Promise.all(RECORD_KINDS.map((kind) => client.stationRuns.records(visitId, { kind, limit: RECORDS_PER_PAGE })));

  return pages.flatMap(({ items: rows }) => rows).sort((first, second) => first.seq - second.seq);
}

// eslint-disable-next-line @typescript-eslint/naming-convention -- cell.json spells this key in snake_case
function costOf(calls: LlmCall[]): { cost_usd?: number } {
  const costs = calls.flatMap(({ costUsd }) => (typeof costUsd === "number" ? [costUsd] : []));

  return costs.length === 0 ? {} : { cost_usd: costs.reduce((sum, cost) => sum + cost, 0) };
}

function tokensOf(calls: LlmCall[]): { input: number; output: number } {
  const counts = calls.map(({ usage = {} }) => usage);
  const sum = (pick: (usage: TokenCounts) => number | undefined) => counts.reduce((total, usage) => total + (pick(usage) ?? 0), 0);

  return {
    input: sum(({ input_tokens: fresh }) => fresh) + sum(({ cache_read_input_tokens: read }) => read) + sum(({ cache_creation_input_tokens: created }) => created),
    output: sum(({ output_tokens: output }) => output),
  };
}

/** `cell.json` comes last and whole: a cell that has one is finished. */
function writeCellFiles(folder: string, result: CellResult, records: StationRunRecordView[]): void {
  mkdirSync(folder, { recursive: true });
  rmSync(join(folder, "acceptance.json"), { force: true });
  rmSync(join(folder, "judge.json"), { force: true });
  writeFileSync(join(folder, "transcript.jsonl"), records.map(({ body }) => `${JSON.stringify(body)}\n`).join(""));
  writeFileSync(join(folder, "cell.json.tmp"), JSON.stringify(result, null, 2));
  renameSync(join(folder, "cell.json.tmp"), join(folder, "cell.json"));
}
