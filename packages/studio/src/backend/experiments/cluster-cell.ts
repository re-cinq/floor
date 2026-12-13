import { createHash } from "node:crypto";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { applyCollection, type CollectionOverlay } from "@re-cinq/floor-pipeline";
import type { FloorClient, RunWatch } from "@re-cinq/floor-client";
import type { Item, RecordKind, StationRunRecordView, TokenCounts } from "@re-cinq/floor-contracts";
import type { CellResult } from "../../protocol.js";
import { floorClientOf } from "../floor-client.js";
import { withFilesStored } from "../floor-run-start.js";

type Narrowed = Pick<CollectionOverlay, "agents" | "pipelines">;

const RECORD_KINDS: RecordKind[] = ["log", "turn", "llm_call"];
const RECORDS_PER_PAGE = 500;
const CLAIM_LIMIT_MS = 600_000;
const CLAIM_LIMIT_TEXT = "10 minutes";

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
  /** Asked once the run has ended: true when the results are to be dropped, as when the experiment was cancelled. */
  abandoned?: () => boolean;
}

/** A cell started on its floor: its run, a way to cancel it, and `stored`, which settles with the cell written, or with nothing when the results were dropped. */
export interface StartedClusterCell {
  run: string;
  cancel: (reason: string) => Promise<void>;
  stored: Promise<CellResult | undefined>;
}

/** Applies the overlay and starts the cell's run on the floor; `stored` settles once the run has ended and `cell.json` and `transcript.jsonl` are written. */
export async function startClusterCell(start: ClusterCellStart): Promise<StartedClusterCell> {
  const client = floorClientOf(start.floor);
  const startItems = await withFilesStored(client, start.asked);

  await applyCollection(start.floor, start.overlay);
  const repo = repoOf(start.asked);
  const { run } = await client.lines.start(start.lineId, { startItems, ...(repo === undefined ? {} : { repo }) });

  const cancel = async (reason: string): Promise<void> => {
    await client.runs.cancel(run.id, reason);
  };

  return { run: run.id, cancel, stored: storeClusterCell(client, start, run.id) };
}

/** Writes the cell of a start that never ran, or that came to no report, as an `error` with Studio's words for it. */
export function writeClusterError(start: ClusterCellStart, reason: string, startedAt = new Date()): CellResult {
  const result: CellResult = {
    ...start.cell,
    fingerprint: fingerprintOf(start),
    state: "error",
    reason,
    produced: [],
    exit_code: null,
    wall_ms: Date.now() - startedAt.getTime(),
    started_at: startedAt.toISOString(),
  };

  writeCellFiles(start.resultFolder, result, []);

  return result;
}

function fingerprintOf(start: ClusterCellStart): CellResult["fingerprint"] {
  const { agents } = start.overlay;
  const [agent] = [...agents.values()];

  return { ...start.fingerprint, prompt_sha256: createHash("sha256").update(agent?.settings.prompt ?? "").digest("hex"), cli_version: `cluster:${start.clusterId}` };
}

/** The run's repository: the subject git item's `<host>/<owner>/<name>`, without its `@<branch>`. */
function repoOf(asked: Record<string, Item>): string | undefined {
  const git = Object.values(asked).find(({ kind }) => kind === "git");

  const [repo] = (git?.ref ?? "").split("@");

  return git === undefined ? undefined : repo;
}

async function storeClusterCell(client: FloorClient, start: ClusterCellStart, runId: string): Promise<CellResult | undefined> {
  const startedAt = new Date();
  const watch = client.runs.watch(runId);

  try {
    return await settled(client, watch, start, { runId, startedAt });
  } catch (cause) {
    return start.abandoned?.() ? undefined : writeClusterError(start, `floor ${start.floorName} failed while the cell ran: ${messageOf(cause)}`, startedAt);
  } finally {
    watch.stop();
  }
}

async function settled(client: FloorClient, watch: RunWatch, start: ClusterCellStart, { runId, startedAt }: { runId: string; startedAt: Date }): Promise<CellResult | undefined> {
  const lost = await endOfRun(client, watch, runId, start);

  if (start.abandoned?.()) return undefined;
  if (lost !== undefined) return writeClusterError(start, lost, startedAt);

  return storeVisit(client, start, runId, startedAt);
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

/** Waits for the run to end; answers why it will not, when no worker claimed its visit in time or the watch was refused. */
async function endOfRun(client: FloorClient, watch: RunWatch, runId: string, start: ClusterCellStart): Promise<string | undefined> {
  const limit = after(CLAIM_LIMIT_MS);
  const first = await Promise.race([watch.ended, limit.passed]);

  limit.stop();

  if (first === "passed" && (await unclaimed(client, runId))) {
    const { runs } = client;

    await runs.cancel(runId, `no worker claimed the visit within ${CLAIM_LIMIT_TEXT}`).catch(() => undefined);

    return `no worker on cluster ${start.clusterId} of floor ${start.floorName} claimed the visit within ${CLAIM_LIMIT_TEXT}`;
  }

  const ended = first === "passed" ? await watch.ended : first;

  return ended.reason === "refused" ? `floor ${start.floorName} refused to show the run: ${ended.detail}` : undefined;
}

function after(milliseconds: number): { passed: Promise<"passed">; stop: () => void } {
  let timer: NodeJS.Timeout | undefined;
  const passed = new Promise<"passed">((resolve) => {
    timer = setTimeout(() => resolve("passed"), milliseconds);
  });

  return { passed, stop: () => clearTimeout(timer) };
}

async function unclaimed(client: FloorClient, runId: string): Promise<boolean> {
  const visits = await client.stationRuns.list({ run: runId });

  return visits.every(({ worker }) => worker === null);
}

async function storeVisit(client: FloorClient, start: ClusterCellStart, runId: string, startedAt: Date): Promise<CellResult> {
  const [visit] = await client.stationRuns.list({ run: runId });

  if (!visit?.report) return writeClusterError(start, `the run on floor ${start.floorName} ended without a report`, startedAt);
  const records = await recordsOf(client, visit.id);
  const calls = records.filter(({ kind }) => kind === "llm_call").map(({ body }) => body as LlmCall);
  const { report } = visit;
  const result: CellResult = {
    ...start.cell,
    fingerprint: fingerprintOf(start),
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

  return result;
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
