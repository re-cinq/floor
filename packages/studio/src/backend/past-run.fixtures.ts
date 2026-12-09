// Run folders as the studio's old local test-run engine left them in a workspace, written by hand so past runs stay readable without that engine.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { vi } from "vitest";
import type { CollectionFile } from "@re-cinq/floor-pipeline";
import { contextOver } from "./agent-run.fixtures.js";
import { rememberLastTest } from "./last-tests.js";
import type { StudioContext } from "./requests.js";
import { collectionOnDisk } from "./studio.fixtures.js";
import { REVIEW_LOOP_COLLECTION, SERVICE_LINE_COLLECTION } from "./test-run.fixtures.js";

export const PAST_STARTED_AT = "2026-11-27T14:12:30.000Z";

const DRAFT_COST_USD = 0.0421;
const DRAFT_AGENT_MS = 8400;
const DRAFT_TEXT = "A draft about tides.\n";
const DRAFT_RESULT_LINE = { type: "result", result: "Done.\nLORE_NODE_RESULT: success", num_turns: 1, total_cost_usd: DRAFT_COST_USD, duration_ms: DRAFT_AGENT_MS };
const STAMP_PARTS = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d).*$/;
const COMPACT_STAMP = "$1$2$3-$4$5$6";

export interface PastRunSetup {
  context: StudioContext;
  collectionDir: string;
  workspace: string;
  configFolder: string;
  opened: string[];
}

/** Where a past run lies: its workspace, and the collection whose lines the studio remembers it for. */
export type PastRunPlace = Pick<PastRunSetup, "collectionDir" | "workspace">;

export interface PastRunOptions {
  startedAt?: string;
  permission?: "acceptEdits" | "bypass";
}

interface RunFolder {
  folder: string;
  startedAt: string;
  permission: "acceptEdits" | "bypass";
}

interface LeftLine {
  line: string;
  entered: Record<string, string>;
  filesOf: (run: RunFolder) => Record<string, string>;
}

const jsonText = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

const jsonLines = (entries: readonly object[]): string => entries.map((entry) => `${JSON.stringify(entry)}\n`).join("");

/** A studio over `files` (review-loop by default) and an empty workspace, its config folder under XDG_CONFIG_HOME; all removed after `body`. */
export async function withPastRunSetup(body: (setup: PastRunSetup) => Promise<void>, files: readonly CollectionFile[] = REVIEW_LOOP_COLLECTION): Promise<void> {
  const configFolder = mkdtempSync(join(tmpdir(), "floor-last-tests-"));
  const scratch = mkdtempSync(join(tmpdir(), "floor-past-run-"));
  const workspace = join(scratch, "workspace");
  const collectionDir = collectionOnDisk(files);
  const { context, opened } = contextOver(collectionDir, {});

  mkdirSync(workspace);
  vi.stubEnv("XDG_CONFIG_HOME", configFolder);

  try {
    await body({ context, collectionDir, workspace, configFolder, opened });
  } finally {
    [configFolder, scratch, collectionDir].forEach((folder) => rmSync(folder, { recursive: true, force: true }));
  }
}

/** Makes the folder other-workspace beside `workspace`. */
export function siblingWorkspace(workspace: string): string {
  const sibling = join(dirname(workspace), "other-workspace");

  mkdirSync(sibling);

  return sibling;
}

/** Review-loop on tides, left at the review visit 002-review-1 that nobody answered: run.json says waiting, as it did when the studio stopped. */
export function stoppedReviewLoopRun(place: PastRunPlace, options: PastRunOptions = {}): Promise<string> {
  return leftRun(place, { line: "review-loop", entered: { topic: "tides" }, filesOf: stoppedReviewLoopFiles }, options);
}

/** Review-loop on tides whose visit 002-review-1 was approved, so the run finished. */
export function settledReviewLoopRun(place: PastRunPlace, options: PastRunOptions = {}): Promise<string> {
  return leftRun(place, { line: "review-loop", entered: { topic: "tides" }, filesOf: settledReviewLoopFiles }, options);
}

/** Service-line left at its service visit 001-build-1, which no worker had answered. */
export function stoppedServiceLineRun(place: PastRunPlace, options: PastRunOptions = {}): Promise<string> {
  return leftRun(place, { line: "service-line", entered: {}, filesOf: stoppedServiceLineFiles }, options);
}

async function leftRun({ collectionDir, workspace }: PastRunPlace, { line, entered, filesOf }: LeftLine, options: PastRunOptions): Promise<string> {
  const { startedAt = PAST_STARTED_AT, permission = "acceptEdits" } = options;
  const folder = join(workspace, `${line}-${startedAt.replace(STAMP_PARTS, COMPACT_STAMP)}`);

  writeFiles(folder, filesOf({ folder, startedAt, permission }));
  await rememberLastTest(collectionDir, line, { workspace, entered });

  return folder;
}

function writeFiles(folder: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
}

function stoppedReviewLoopFiles(run: RunFolder): Record<string, string> {
  return {
    ...definitionsOf(REVIEW_LOOP_COLLECTION),
    ...writtenDraftFiles(run),
    "run.json": reviewLoopSummary(run, { status: "waiting" }),
    "timeline.jsonl": jsonLines(reviewLoopTimeline(run.startedAt)),
  };
}

function settledReviewLoopFiles(run: RunFolder): Record<string, string> {
  const { startedAt } = run;

  return {
    ...stoppedReviewLoopFiles(run),
    "run.json": reviewLoopSummary(run, { status: "settled", ending: { outcome: "finished" } }),
    "timeline.jsonl": jsonLines([
      ...reviewLoopTimeline(startedAt),
      { "at": startedAt, type: "visit_reported", visit: "002-review-1", outcome: "approved" },
      { "at": startedAt, type: "run_settled", outcome: "finished" },
    ]),
    "visits/002-review-1/visit.json": jsonText({
      id: "002-review-1",
      node: "review",
      station: "reviewer",
      iteration: 1,
      mode: "simulated",
      openedAt: startedAt,
      reportedAt: startedAt,
      durationMs: 0,
      outcome: "approved",
      next: "done",
    }),
  };
}

function stoppedServiceLineFiles({ startedAt, permission }: RunFolder): Record<string, string> {
  return {
    ...definitionsOf(SERVICE_LINE_COLLECTION),
    "run.json": jsonText({ line: "service-line", startedAt, startItems: {}, status: "waiting", permission, totals: totalsOf([{ nodeId: "build", costUsd: 0 }]) }),
    "timeline.jsonl": jsonLines([
      { "at": startedAt, type: "run_started", line: "service-line" },
      { "at": startedAt, type: "visit_opened", visit: "001-build-1", node: "build", iteration: 1, mode: "simulated" },
    ]),
    "visits/001-build-1/inputs.json": jsonText({}),
  };
}

/** What the agent visit 001-write-1 left, and the draft the review visit 002-review-1 was given. */
function writtenDraftFiles({ folder, startedAt }: RunFolder): Record<string, string> {
  const draftPath = join(folder, "visits", "001-write-1", "outputs", "draft.md");

  return {
    "visits/001-write-1/inputs.json": jsonText({ topic: "tides" }),
    "visits/001-write-1/prompt.md": `Write a short draft about tides into the file ${join(folder, "visits", "001-write-1", "work", "draft.md")}.\n\nIf there is feedback, address it: {feedback}\n\nWhen the file is written, end your reply with this line on its own:\n\nLORE_NODE_RESULT: success`,
    "visits/001-write-1/transcript.jsonl": jsonLines([DRAFT_RESULT_LINE]),
    "visits/001-write-1/work/draft.md": DRAFT_TEXT,
    "visits/001-write-1/outputs/draft.md": DRAFT_TEXT,
    "visits/001-write-1/visit.json": jsonText({
      id: "001-write-1",
      node: "write",
      station: "draft-writer",
      iteration: 1,
      mode: "local",
      openedAt: startedAt,
      reportedAt: startedAt,
      durationMs: 0,
      outcome: "success",
      agentDurationMs: DRAFT_AGENT_MS,
      costUsd: DRAFT_COST_USD,
      produced: { draft: draftPath },
      next: "review",
    }),
    "visits/002-review-1/inputs.json": jsonText({ draft: draftPath }),
  };
}

function reviewLoopTimeline(startedAt: string): object[] {
  return [
    { "at": startedAt, type: "run_started", line: "review-loop" },
    { "at": startedAt, type: "visit_opened", visit: "001-write-1", node: "write", iteration: 1, mode: "local" },
    { "at": startedAt, type: "visit_reported", visit: "001-write-1", outcome: "success" },
    { "at": startedAt, type: "visit_opened", visit: "002-review-1", node: "review", iteration: 1, mode: "simulated" },
  ];
}

function reviewLoopSummary({ startedAt, permission }: RunFolder, progress: { status: string; ending?: { outcome: string } }): string {
  const totals = totalsOf([
    { nodeId: "write", costUsd: DRAFT_COST_USD },
    { nodeId: "review", costUsd: 0 },
  ]);

  return jsonText({ line: "review-loop", startedAt, startItems: { topic: { kind: "value", ref: "tides", by: "start" } }, ...progress, permission, totals });
}

function totalsOf(nodes: { nodeId: string; costUsd: number }[]) {
  return {
    run: { visits: nodes.length, durationMs: 0, costUsd: nodes.reduce((sum, { costUsd }) => sum + costUsd, 0), costUnstated: 0 },
    nodes: nodes.map(({ nodeId, costUsd }) => ({ nodeId, visits: 1, durationMs: 0, costUsd, costUnstated: 0 })),
  };
}

function definitionsOf(collection: readonly CollectionFile[]): Record<string, string> {
  return Object.fromEntries(collection.map(({ path, text }) => [join("definitions", path), text]));
}
