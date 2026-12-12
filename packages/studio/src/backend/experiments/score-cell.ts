import { existsSync, readFileSync } from "node:fs";
import { cp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Experiment } from "@re-cinq/floor-pipeline";
import { acceptanceSchema, type CellResult } from "../../protocol.js";
import { acceptanceRunOf } from "./acceptance-run.js";
import { baselineOf, copyReferenceFiles } from "./baseline.js";
import { cellCheckoutFolderOf } from "./cell-checkout.js";

type Acceptance = NonNullable<CellResult["acceptance"]>;

export interface ScoreContext {
  experiment: Experiment;
  /** `<root>`: where the cell checkouts live. */
  root: string;
  /** `experiments/<id>/`. */
  experimentFolder: string;
  /** The cell's results folder, where `cell.json` is. */
  resultFolder: string;
  version: string;
  env: NodeJS.ProcessEnv;
}

/** Runs the scorers on a finished cell; each writes its own file beside `cell.json`, and the result carries what they found. A cell with no scorer to run comes back as it was. */
export async function scoreCell(cell: CellResult, context: ScoreContext): Promise<CellResult> {
  const acceptance = await acceptanceScoreOf(cell, context);

  return acceptance === undefined ? cell : { ...cell, acceptance };
}

/** The cell's results with the scores already on disk, and those of a done cell that Studio stopped before scoring. */
export async function scoredCellOf(cell: CellResult, context: ScoreContext): Promise<CellResult> {
  const stored = storedAcceptanceOf(context.resultFolder);

  return stored ? { ...cell, acceptance: stored } : scoreCell(cell, context);
}

function storedAcceptanceOf(folder: string): Acceptance | undefined {
  const file = join(folder, "acceptance.json");

  if (!existsSync(file)) return undefined;
  const parsed = acceptanceSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));

  return parsed.success ? parsed.data : undefined;
}

async function acceptanceScoreOf(cell: CellResult, context: ScoreContext): Promise<Acceptance | undefined> {
  const { experiment, root, experimentFolder, resultFolder, version, env } = context;
  const found = acceptanceOf(cell, context);

  if (found === undefined) return undefined;
  const { task, command, referenceSha, files } = found;
  const base = { root, experiment: experiment.id, task: task.id, startSha: task.start_sha, repo: experiment.subject.repo, setup: experiment.subject.setup, env };
  const { red } = await baselineOf({ ...base, referenceSha, files, command, baselineFile: join(experimentFolder, "baseline", `${task.id}.json`) });
  const checkout = cellCheckoutFolderOf({ ...base, version, arm: cell.arm, replicate: cell.replicate });
  const run = await runOnTreeCopy({ checkout, repo: base.repo, referenceSha, files, command, env });
  const acceptance: Acceptance = { red_on_base: red, green_after: run.passed, passed: red && run.passed, tail: run.tail, timed_out: run.timedOut };

  await writeFile(join(resultFolder, "acceptance.json"), JSON.stringify(acceptance, null, 2));

  return acceptance;
}

/** The task's acceptance files and their commit, when the cell is done and there is a command to run them. */
function acceptanceOf(cell: CellResult, { experiment }: ScoreContext) {
  const task = experiment.tasks.find(({ id }) => id === cell.task);
  const command = experiment.subject.acceptance_command;

  if (cell.state !== "done" || task === undefined || command === undefined) return undefined;

  return filesOf(task, command);
}

function filesOf(task: Experiment["tasks"][number], command: string) {
  const { reference_sha: referenceSha, acceptance: files = [] } = task;

  return referenceSha === undefined || files.length === 0 ? undefined : { task, command, referenceSha, files };
}

interface TreeRun {
  checkout: string;
  repo: string;
  referenceSha: string;
  files: string[];
  command: string;
  env: NodeJS.ProcessEnv;
}

/** Runs the acceptance files of `referenceSha` on a copy of the agent's tree, which is removed afterwards; the checkout itself is never given them. */
async function runOnTreeCopy({ checkout, repo, referenceSha, files, command, env }: TreeRun) {
  const copy = `${checkout}.score`;

  await rm(copy, { recursive: true, force: true });

  try {
    await cp(checkout, copy, { recursive: true, verbatimSymlinks: true });
    await copyReferenceFiles({ repo, referenceSha, files, env }, copy);

    return await acceptanceRunOf({ command, files, folder: copy, env });
  } finally {
    await rm(copy, { recursive: true, force: true });
  }
}
