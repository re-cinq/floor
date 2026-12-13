import { execFile as execFileCallback } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import type { Experiment } from "@re-cinq/floor-pipeline";
import { judgeSchema, type CellResult } from "../../protocol.js";
import { runEndOf } from "../../run/run-end.js";
import type { NodeView } from "../../view.js";
import { homeExpanded } from "../expand-home.js";
import { judgePromptOf, type JudgePromptInput } from "./judge-prompt.js";
import { judgeOf, type JudgeResult } from "./judge-run.js";

const execFile = promisify(execFileCallback);
const MAX_OUTPUT_BYTES = 268_435_456;

export interface JudgeCellInput {
  experiment: Experiment;
  cell: CellResult;
  /** The station's node, for its description and produces. */
  node: NodeView | undefined;
  /** The cell's results folder, where `cell.json` is. */
  resultFolder: string;
  /** The folder the agent ran in. */
  runFolder: string;
  /** Where the experiment's own files are, for the file needs. */
  experimentFolder: string;
  env: NodeJS.ProcessEnv;
  stopping?: AbortSignal;
}

/** Whether the experiment asks for a judge and the cell is one it grades. */
export function isJudged({ experiment, cell }: Pick<JudgeCellInput, "experiment" | "cell">): boolean {
  return experiment.judge !== undefined && cell.state === "done";
}

/** Grades a done cell and writes `judge.json` beside `cell.json`, which it never touches. A cell with no judge, or not done, is not graded. */
export async function judgeCellOf(input: JudgeCellInput): Promise<JudgeResult | undefined> {
  const { judge } = input.experiment;

  if (judge === undefined || !isJudged(input)) return undefined;
  const result = await gradeOf(input, judge).catch((cause: Error) => ({ model: judge.model, error: cause.message.trim() }));

  if (input.stopping?.aborted === true) return undefined;
  await writeFile(join(input.resultFolder, "judge.json"), `${JSON.stringify(result, null, 2)}\n`);

  return result;
}

/** What the judge says of the cell; throws when it cannot be asked, as when a need's file or the subject repository is gone. */
async function gradeOf(input: JudgeCellInput, { model, effort }: NonNullable<Experiment["judge"]>): Promise<JudgeResult> {
  const { env, stopping } = input;

  return judgeOf({ model, effort, prompt: await promptOf(input), reference: referenceShaOf(input) !== undefined, env, ...(stopping === undefined ? {} : { stopping }) });
}

/** The judge a cell's folder holds. */
export function storedJudgeOf(resultFolder: string): JudgeResult | undefined {
  try {
    return judgeSchema.safeParse(JSON.parse(readFileSync(join(resultFolder, "judge.json"), "utf8"))).data as JudgeResult | undefined;
  } catch {
    return undefined;
  }
}

function referenceShaOf(input: Pick<JudgeCellInput, "experiment" | "cell">): string | undefined {
  return taskOf(input)?.reference_sha;
}

function taskOf({ experiment, cell }: Pick<JudgeCellInput, "experiment" | "cell">): Experiment["tasks"][number] | undefined {
  return experiment.tasks.find(({ id }) => id === cell.task);
}

async function promptOf(input: JudgeCellInput): Promise<string> {
  const referenceDiff = await referenceDiffOf(input);

  return judgePromptOf({ ...stationPartsOf(input), ...(referenceDiff === undefined ? {} : { referenceDiff }) });
}

/** Everything the prompt holds but the reference. */
function stationPartsOf(input: JudgeCellInput): Omit<JudgePromptInput, "referenceDiff"> {
  const { cell, resultFolder, node } = input;

  return {
    description: descriptionOf(node),
    needs: needsOf(input),
    outcome: cell.outcome ?? "",
    answer: runEndOf(transcriptOf(resultFolder))?.answer,
    produced: producesOf(input),
    agentDiff: textOf(join(resultFolder, "diff.patch")),
  };
}

function descriptionOf(node: NodeView | undefined): string {
  return node?.description ?? "";
}

function needsOf(input: JudgeCellInput) {
  return Object.entries(taskOf(input)?.needs ?? {}).map(([name, need]) => needOf(name, need, input.experimentFolder));
}

function textOf(file: string): string {
  return existsSync(file) ? readFileSync(file, "utf8") : "";
}

/** The file produces the agent left, as text. */
function producesOf({ cell, node, runFolder }: JudgeCellInput): { name: string; text: string }[] {
  const found = (name: string) => cell.produced.some((each) => each.name === name && each.found);

  return (node?.produces ?? []).filter(({ kind, name }) => kind === "file" && found(name)).flatMap(({ name, path }) => producedOf(name, path, runFolder));
}

function transcriptOf(resultFolder: string): { stream: "stdout"; text: string }[] {
  const file = join(resultFolder, "transcript.jsonl");

  return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((text) => ({ stream: "stdout" as const, text })) : [];
}

function needOf(name: string, { file, value, git }: Partial<Record<"file" | "value" | "git", string>>, folder: string) {
  if (git !== undefined) return { name, kind: "git" as const };
  if (file !== undefined) return { name, kind: "file" as const, text: readFileSync(join(folder, file), "utf8") };

  return { name, kind: "value" as const, text: value ?? "" };
}

function producedOf(name: string, path: string | undefined, runFolder: string): { name: string; text: string }[] {
  const file = join(runFolder, path ?? name);

  return existsSync(file) ? [{ name, text: readFileSync(file, "utf8") }] : [];
}

async function referenceDiffOf(input: JudgeCellInput): Promise<string | undefined> {
  const referenceSha = referenceShaOf(input);

  if (referenceSha === undefined) return undefined;
  const args = ["-C", homeExpanded(subjectRepoOf(input)), "diff", "--no-color", "--no-ext-diff", "--no-renames", taskOf(input)?.start_sha ?? "", referenceSha];
  const { stdout } = await execFile("git", args, { env: input.env, maxBuffer: MAX_OUTPUT_BYTES });

  return stdout;
}

function subjectRepoOf({ experiment }: JudgeCellInput): string {
  const { subject } = experiment;

  return subject.repo;
}
