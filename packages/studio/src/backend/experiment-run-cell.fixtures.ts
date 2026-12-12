import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { vi } from "vitest";
import type { CollectionFile } from "@re-cinq/floor-pipeline";
import { agentMarkdown } from "./collection-view.fixtures.js";
import { isExecutable } from "./host-cli.js";
import { collectionOnDisk, openClient, startedStudio, type Client } from "./studio.fixtures.js";

const LINE_BREAK_CODE = 10;
export const NEWLINE = String.fromCharCode(LINE_BREAK_CODE);
const CACHE_HASH_LENGTH = 12;

export const CELL_LINE_YAML = [
  "line:",
  "  id: flow",
  "  entry: work",
  "  exit: done",
  "  args:",
  "    ticket:",
  "      kind: file",
  "    repo:",
  "      kind: git",
  "    note:",
  "      kind: value",
  "  nodes:",
  "    - id: work",
  "      station: worker",
  "    - id: polish",
  "      station: polisher",
  "    - id: done",
  "  edges:",
  "    - from: work",
  "      to: polish",
  "      on: success",
  "    - from: work",
  "      to: polish",
  "      on: failed",
  "    - from: polish",
  "      to: done",
  "      on: success",
  "stations:",
  "  worker:",
  "    description: Works a task.",
  "    kind: agent",
  "    agent_definition: worker",
  "    outcomes: [success, failed]",
  "    needs:",
  "      - name: ticket",
  "        kind: file",
  "      - name: repo",
  "        kind: git",
  "      - name: note",
  "        kind: value",
  "    produces:",
  "      - name: draft",
  "        kind: file",
  "        path: draft.md",
  "  polisher:",
  "    description: Polishes the draft.",
  "    kind: agent",
  "    agent_definition: polisher",
  "    outcomes: [success]",
  "    needs:",
  "      - name: draft",
  "        kind: file",
  "    produces: []",
  "",
].join(NEWLINE);

export function cellCollectionFiles(): CollectionFile[] {
  return [
    { path: "flow/assembly-line.yaml", text: CELL_LINE_YAML },
    { path: "flow/agents/worker.md", text: agentMarkdown("Work {ticket} in {repo} with {note}.", ["model: claude-sonnet-5-5", ""].join(NEWLINE)) },
    { path: "flow/agents/worker.extra.md", text: `Check edge cases.${NEWLINE}` },
    { path: "flow/agents/polisher.md", text: agentMarkdown("Polish {draft}.", ["model: claude-sonnet-5-5", ""].join(NEWLINE)) },
  ];
}

export function createSubjectRepo(scratches: string[]): { repo: string; startSha: string; laterSha: string } {
  const repo = mkdtempSync(join(tmpdir(), "studio-cell-repo-"));

  scratches.push(repo);
  gitIn(repo, ["init", "-q"]);
  gitCommit(repo, "README.md", `seed${NEWLINE}`, "seed");
  const startSha = gitIn(repo, ["rev-parse", "HEAD"]);

  gitCommit(repo, "later.txt", `later${NEWLINE}`, "later");
  const laterSha = gitIn(repo, ["rev-parse", "HEAD"]);

  return { repo, startSha, laterSha };
}

function gitCommit(repo: string, file: string, content: string, message: string): void {
  writeFileSync(join(repo, file), content);
  gitIn(repo, ["add", file]);
  gitIn(repo, ["-c", "user.name=Author", "-c", "user.email=author@example.com", "commit", "-q", "-m", message]);
}

export function gitIn(repo: string, args: string[]): string {
  return execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
}

export function isolatedCellEnv(scratches: string[], claudeScript: string): { scratch: string; cacheDir: string; runEnv: Record<string, string> } {
  const scratch = mkdtempSync(join(tmpdir(), "studio-cell-env-"));
  const bin = join(scratch, "bin");
  const cacheDir = join(scratch, "cache");

  scratches.push(scratch);
  mkdirSync(bin);
  mkdirSync(cacheDir);
  writeFileSync(join(bin, "claude"), claudeScript, { mode: 0o755 });
  vi.stubEnv("XDG_CACHE_HOME", cacheDir);

  return { scratch, cacheDir, runEnv: { PATH: pathWithBinFirst(bin) } };
}

function pathWithBinFirst(bin: string): string {
  const pathEntries = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  const gitBinary = pathEntries.map((entry) => join(entry, "git")).find(isExecutable);
  const filteredEntries = pathEntries.filter((entry) => !hasAnyAgentCli(entry));

  if (gitBinary) symlinkSync(gitBinary, join(bin, "git"));

  return [bin, ...filteredEntries].join(delimiter);
}

function hasAnyAgentCli(entry: string): boolean {
  return isExecutable(join(entry, "claude")) || isExecutable(join(entry, "codex")) || isExecutable(join(entry, "gemini"));
}

export function experimentSpec(repo: string, startSha: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    line: "flow",
    station: "work",
    runs_on: "local",
    subject: { repo, checks: [] },
    tasks: [{ id: "t-1", start_sha: startSha, needs: { ticket: { file: "tasks/t-1.md" }, repo: { git: "subject" }, note: { value: "hello" } } }],
    arms: [{ model: "claude-haiku-5-5" }],
    replicates: 1,
    parallel: 1,
    budget_usd: 10,
    judge: { model: "claude-opus-5-5" },
    ...overrides,
  };
}

export function writeExperimentSetup(dir: string, id: string, body: Record<string, unknown>): void {
  const folder = join(dir, "experiments", id);
  const ticketFile = join(folder, "tasks", "t-1.md");

  mkdirSync(dirname(ticketFile), { recursive: true });
  writeFileSync(ticketFile, `# Task 1${NEWLINE}`);
  writeFileSync(join(folder, "experiment.json"), JSON.stringify({ id, ...body }, null, 2));
}

export async function openExperimentStudio(files: readonly CollectionFile[], runEnv: Record<string, string>, scratches: string[]): Promise<{ dir: string; client: Client }> {
  const dir = collectionOnDisk(files);

  scratches.push(dir);
  const studio = await startedStudio({ dir, origins: [], runEnv });
  const client = await openClient(studio.url, { token: studio.token });

  await client.next();

  return { dir, client };
}

export async function sendRequest(client: Client, payload: Record<string, unknown> & { id: string }): Promise<Record<string, unknown>> {
  client.send(payload);

  return nextMatchingFrame(client, (frame) => "id" in frame && frame.id === payload.id);
}

export async function runCellAndWait(client: Client, experimentId: string, arm: string, reqId: string): Promise<{ startReply: Record<string, unknown>; cell: Record<string, unknown>; experimentId: unknown }> {
  const startReply = await sendRequest(client, { id: reqId, type: "experiment.run_cell", experiment_id: experimentId, task: "t-1", arm, replicate: 1, permission: "acceptEdits" });

  if (startReply.type !== "result") throw new Error(`experiment.run_cell refused: ${String(startReply.reason)}`);
  const push = await nextMatchingFrame(client, (frame) => String(frame.type) === "experiment.cell");

  return { startReply, cell: push.cell as Record<string, unknown>, experimentId: push.experiment_id };
}

async function nextMatchingFrame(client: Client, matches: (frame: Record<string, unknown>) => boolean): Promise<Record<string, unknown>> {
  const frame = await client.next();

  return matches(frame) ? frame : nextMatchingFrame(client, matches);
}

export function packHashOf(dir: string): string {
  return createHash("sha256").update(realpathSync(dir)).digest("hex").slice(0, CACHE_HASH_LENGTH);
}

export interface CellArtifactInput {
  dir: string;
  cacheDir: string;
  repo: string;
  laterSha: string;
  setupCounter: string;
  callsLog: string;
  assistantTurn: string;
  haikuResult: string;
  firstCell: Record<string, unknown>;
}

export function collectCellArtifacts(input: CellArtifactInput) {
  const stationVersion = String((input.firstCell.fingerprint as Record<string, unknown>).station_version);
  const cellDir = join(input.dir, "experiments", "alpha", "cells", stationVersion, "t-1", "claude-haiku-5-5", "rep-1");
  const cellOnDisk = JSON.parse(readFileSync(join(cellDir, "cell.json"), "utf8")) as Record<string, unknown>;
  const transcriptOnDisk = readFileSync(join(cellDir, "transcript.jsonl"), "utf8");
  const checkoutDir = join(input.cacheDir, "floor-studio", "cells", packHashOf(input.dir), "alpha", stationVersion, "t-1", "claude-haiku-5-5", "rep-1");

  return {
    cellOnDisk,
    hasReason: "reason" in cellOnDisk,
    hasCost: "cost_usd" in cellOnDisk,
    hasTurns: "turns" in cellOnDisk,
    hasTokens: "tokens" in cellOnDisk,
    setupRuns: lineCount(input.setupCounter),
    checkoutExists: existsSync(checkoutDir),
    runFolderExists: existsSync(`${checkoutDir}.run`),
    checkoutRefs: gitIn(checkoutDir, ["for-each-ref", "--format=%(refname)"]),
    checkoutRemotes: gitIn(checkoutDir, ["remote"]),
    checkoutHead: gitIn(checkoutDir, ["rev-parse", "HEAD"]),
    checkoutHasLaterCommit: hasCommit(checkoutDir, input.laterSha),
    callsLog: readFileSync(input.callsLog, "utf8"),
    transcriptHasAssistant: transcriptOnDisk.includes(input.assistantTurn),
    transcriptHasResult: transcriptOnDisk.includes(input.haikuResult),
    subjectHead: gitIn(input.repo, ["rev-parse", "HEAD"]),
    subjectStatus: gitIn(input.repo, ["status", "--porcelain"]),
  };
}

function lineCount(filePath: string): number {
  const trimmed = readFileSync(filePath, "utf8").trim();

  return trimmed.split(NEWLINE).length;
}

function hasCommit(repo: string, sha: string): boolean {
  try {
    execFileSync("git", ["cat-file", "-e", `${sha}^{commit}`], { cwd: repo, stdio: "ignore" });

    return true;
  } catch {
    return false;
  }
}
