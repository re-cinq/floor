import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { NEWLINE, experimentSpec, sendRequest, writeExperimentSetup } from "./experiment-run-cell.fixtures.js";
import type { Client } from "./studio.fixtures.js";

const cellProgressSchema = z.object({
  task: z.string(),
  arm: z.string(),
  replicate: z.number(),
  state: z.enum(["waiting", "running", "done", "error"]),
  outcome: z.string().optional(),
  reason: z.string().optional(),
  run: z.string().optional(),
});

export const progressSchema = z.object({
  experiment_id: z.string(),
  state: z.enum(["idle", "running", "cancelled", "budget_reached", "finished"]),
  version: z.string(),
  cells: z.array(cellProgressSchema),
  spent_usd: z.number(),
  uncosted: z.number(),
});

export type CellProgress = z.infer<typeof cellProgressSchema>;
export type Progress = z.infer<typeof progressSchema>;

const END_STATES = new Set(["finished", "cancelled", "budget_reached"]);

export interface TwoTaskInput {
  repo: string;
  startSha: string;
  dir: string;
  id: string;
  overrides?: Record<string, unknown>;
}

export function writeTwoTaskExperiment({ repo, startSha, dir, id, overrides = {} }: TwoTaskInput): void {
  const tasks = [
    { id: "t-1", start_sha: startSha, needs: { ticket: { file: "tasks/t-1.md" }, repo: { git: "subject" }, note: { value: "hello" } } },
    { id: "t-2", start_sha: startSha, needs: { ticket: { file: "tasks/t-2.md" }, repo: { git: "subject" }, note: { value: "hello" } } },
  ];

  writeExperimentSetup(dir, id, experimentSpec(repo, startSha, { tasks, ...overrides }));
  const taskTwo = join(dir, "experiments", id, "tasks", "t-2.md");

  mkdirSync(dirname(taskTwo), { recursive: true });
  writeFileSync(taskTwo, `# Task 2${NEWLINE}`);
}

export async function startAndWaitProgress(
  client: Client,
  payload: Record<string, unknown> & { id: string },
  experimentId = String(payload["experiment_id"]),
): Promise<{ reply: Record<string, unknown>; startOrder: string[]; final: Progress }> {
  const { reply, frames } = await startAndWaitUntil(client, payload, (progress) => END_STATES.has(progress.state), experimentId);

  return { reply, startOrder: runningOrderOf(frames), final: frames.at(-1)! };
}

export async function startAndWaitUntil(
  client: Client,
  payload: Record<string, unknown> & { id: string },
  matches: (progress: Progress) => boolean,
  experimentId = String(payload["experiment_id"]),
): Promise<{ reply: Record<string, unknown>; frames: Progress[] }> {
  client.send(payload);
  const frames: Progress[] = [];
  let reply: Record<string, unknown> | undefined;

  for (;;) {
    const frame = await client.next();

    reply = reply ?? readStartReply(frame, payload.id);
    collectProgressFrame(frame, experimentId, frames);
    if (reply && frames.some(matches)) return { reply, frames };
  }
}

function readStartReply(frame: Record<string, unknown>, requestId: string): Record<string, unknown> | undefined {
  if (!("id" in frame) || frame.id !== requestId) return undefined;
  if (frame.type !== "result") throw new Error(`experiment.start refused: ${String(frame.reason)}`);

  return frame;
}

function collectProgressFrame(frame: Record<string, unknown>, experimentId: string, frames: Progress[]): void {
  if (frame.type !== "experiment.progress") return;
  const parsed = progressSchema.parse((frame as { progress: unknown }).progress);

  if (parsed.experiment_id === experimentId) frames.push(parsed);
}

export async function waitForProgress(client: Client, experimentId: string, matches: (progress: Progress) => boolean): Promise<Progress> {
  for (;;) {
    const frame = await client.next();

    if (frame.type !== "experiment.progress") continue;
    const parsed = progressSchema.parse((frame as { progress: unknown }).progress);

    if (parsed.experiment_id === experimentId && matches(parsed)) return parsed;
  }
}

function runningOrderOf(frames: Progress[]): string[] {
  const seenRunning = new Set<string>();
  const startOrder: string[] = [];

  for (const progress of frames) recordRunningCells(progress.cells, seenRunning, startOrder);

  return startOrder;
}

function recordRunningCells(cells: CellProgress[], seenRunning: Set<string>, startOrder: string[]): void {
  for (const cell of cells) {
    const key = `${cell.task}/${cell.arm}/rep-${cell.replicate}`;

    if (cell.state === "running" && !seenRunning.has(key)) {
      seenRunning.add(key);
      startOrder.push(key);
    }
  }
}

export function countCellsInState({ cells }: Progress, target: CellProgress["state"]): number {
  return cells.filter(({ state }) => state === target).length;
}

export function cellFilesUnder(folder: string): string[] {
  if (!existsSync(folder)) return [];
  const entries = readdirSync(folder, { withFileTypes: true });
  const found = entries.flatMap((entry) => {
    const full = join(folder, entry.name);

    if (entry.isDirectory()) return cellFilesUnder(full);

    return entry.name === "cell.json" ? [full] : [];
  });

  return found.sort();
}

export { sendRequest };
