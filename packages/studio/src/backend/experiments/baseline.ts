import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { acceptanceRunOf } from "./acceptance-run.js";
import { preparedCheckoutOf, type PreparedCheckoutInput } from "./cell-checkout.js";

const run = promisify(execFile);

export interface BaselineInput extends PreparedCheckoutInput {
  referenceSha: string;
  /** The task's acceptance files, taken from `referenceSha`. */
  files: string[];
  /** The subject's `acceptance_command`. */
  command: string;
  /** Where `experiments/<id>/baseline/<task>.json` goes. */
  baselineFile: string;
}

/** What `baseline/<task>.json` holds: whether the acceptance tests are red at the start. */
/* eslint-disable @typescript-eslint/naming-convention -- the stored file spells these keys in snake_case */
export interface Baseline {
  start_sha: string;
  reference_sha: string;
  files: string[];
  command: string;
  red: boolean;
  tail: string;
}
/* eslint-enable @typescript-eslint/naming-convention */

/** The task's start-red result: the stored one while start, reference, files and command are the same, else a run of the files on a copy of the prepared start tree. */
export async function baselineOf(input: BaselineInput): Promise<Baseline> {
  const { startSha, referenceSha, files, command, baselineFile } = input;
  const stored = storedBaselineOf(baselineFile);

  if (stored && isFor(stored, { startSha, referenceSha, files, command })) return stored;

  const { passed, tail } = await runOnStartCopy(input);
  const baseline: Baseline = { start_sha: startSha, reference_sha: referenceSha, files, command, red: !passed, tail };

  await mkdir(dirname(baselineFile), { recursive: true });
  await writeFile(baselineFile, JSON.stringify(baseline, null, 2));

  return baseline;
}

function storedBaselineOf(file: string): Baseline | undefined {
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Baseline) : undefined;
}

function isFor(stored: Baseline, { startSha, referenceSha, files, command }: Pick<BaselineInput, "startSha" | "referenceSha" | "files" | "command">): boolean {
  return [stored.start_sha === startSha, stored.reference_sha === referenceSha, stored.command === command, sameFiles(stored.files, files)].every(Boolean);
}

function sameFiles(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((file, index) => file === right[index]);
}

async function runOnStartCopy(input: BaselineInput): Promise<{ passed: boolean; tail: string }> {
  const copy = join(input.root, input.experiment, "baseline-copy", input.task);

  await rm(copy, { recursive: true, force: true });

  try {
    await cp(await preparedCheckoutOf(input), copy, { recursive: true, verbatimSymlinks: true });
    await copyReferenceFiles(input, copy);

    return await acceptanceRunOf({ command: input.command, files: input.files, folder: copy, env: input.env });
  } finally {
    await rm(copy, { recursive: true, force: true });
  }
}

/** Writes each acceptance file as `referenceSha` has it into the folder, over whatever is there. */
export async function copyReferenceFiles({ repo, referenceSha, files, env }: Pick<BaselineInput, "repo" | "referenceSha" | "files" | "env">, folder: string): Promise<void> {
  for (const file of files) {
    const { stdout } = await run("git", ["show", `${referenceSha}:${file}`], { cwd: repo, env, encoding: "buffer", maxBuffer: Infinity });

    await mkdir(dirname(join(folder, file)), { recursive: true });
    await writeFile(join(folder, file), stdout);
  }
}
