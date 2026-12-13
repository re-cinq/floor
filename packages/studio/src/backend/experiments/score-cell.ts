import { execFile as execFileCallback } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { scoreChecks, type Check } from "./score-checks.js";
import { referenceOf, type Reference } from "./score-reference.js";

const execFile = promisify(execFileCallback);
/** A patch whatever the user's git is set to, since it is read by `git apply`. */
const PLAIN_PATCH = ["--binary", "--no-color", "--no-ext-diff", "--src-prefix=a/", "--dst-prefix=b/"];

export interface ScoreInput {
  checkout: string;
  startSha: string;
  subjectRepo: string;
  referenceSha?: string;
  folder: string;
  env: NodeJS.ProcessEnv;
  /** The subject's checks, run on a copy at `copy`; none when it has none. */
  checks?: { copy: string; setup?: string; list: Check[] };
  /** Aborted when Studio closes: a scorer it stops writes nothing. */
  stopping?: AbortSignal;
}

export interface Scored {
  reference?: Reference;
  /** Why the reference could not be scored. */
  scoreError?: string;
}

/** Runs the scorers on a finished cell: the reference (`diff.patch` and `reference.json`) and the subject's checks (`checks.json`). A scorer that throws writes `{ "error" }` to its own file and the others still run. What the reference says is returned for `cell.json`. */
export async function scoreCell(input: ScoreInput): Promise<Scored> {
  const { checks, folder } = input;
  const { stopping } = input;
  const reference = await guarded(join(folder, "reference.json"), () => referenceScore(input), stopping);

  if (checks !== undefined) {
    const optional = { ...(checks.setup === undefined ? {} : { setup: checks.setup }), ...(stopping === undefined ? {} : { stopping }) };

    await guarded(join(folder, "checks.json"), () => scoreChecks({ checkout: input.checkout, copy: checks.copy, folder, env: input.env, checks: checks.list, ...optional }), stopping);
  }

  return { ...(reference.value === undefined ? {} : { reference: reference.value }), ...(reference.error === undefined ? {} : { scoreError: reference.error }) };
}

/** Runs one scorer; when it throws, its message goes to its own file and the others still run. A scorer stopped because Studio closed writes nothing, so it is scored again later. */
async function guarded<T>(file: string, scorer: () => Promise<T>, stopping?: AbortSignal): Promise<{ value?: T; error?: string }> {
  try {
    return { value: await scorer() };
  } catch (cause) {
    const error = (cause as Error).message.trim();

    if (stopping?.aborted !== true) await writeFile(file, `${JSON.stringify({ error }, null, 2)}\n`);

    return { error };
  }
}

/** The results folders queued to be scored again, so a cell already queued is not queued twice. */
const rescoring = new Set<string>();
let rescoreQueue: Promise<unknown> = Promise.resolve();

/** Scores a finished cell again later, one cell after the other, and calls `onScored` when it is done. A cell already queued is left alone. */
export function scoreCellLater(input: ScoreInput, onScored: () => void): void {
  if (rescoring.has(input.folder)) return;
  rescoring.add(input.folder);
  rescoreQueue = rescoreQueue
    .then(() => scoreCell(input))
    .then(onScored)
    .catch(() => undefined)
    .finally(() => rescoring.delete(input.folder));
}

/** Writes `diff.patch`, and `reference.json` when the task has a `reference_sha`. The agent's whole change since `startSha` (commits, staged, unstaged and new files, not ignored ones) is read through a temporary index so the checkout's own is left alone. Git writes the patch itself, so a file in another encoding keeps its bytes. */
async function referenceScore(input: ScoreInput): Promise<Reference | undefined> {
  const { checkout, startSha, referenceSha, folder } = input;
  const scratch = await mkdtemp(join(tmpdir(), "floor-score-"));
  const scoped = { ...input.env, GIT_INDEX_FILE: join(scratch, "index") };
  const git = (args: string[]) => execFile("git", ["-C", checkout, ...args], { env: scoped });

  try {
    await git(["read-tree", "HEAD"]);
    await git(["add", "-A"]);
    await git(["diff", "--cached", ...PLAIN_PATCH, `--output=${join(folder, "diff.patch")}`, startSha]);
    if (referenceSha === undefined) return undefined;

    const reference = await referenceOf({ checkout, subjectRepo: input.subjectRepo, startSha, referenceSha, env: input.env }, scoped);

    await writeFile(join(folder, "reference.json"), `${JSON.stringify(reference, null, 2)}\n`);

    return reference;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
