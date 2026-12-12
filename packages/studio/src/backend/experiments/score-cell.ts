import { execFile as execFileCallback } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { referenceOf, type Reference } from "./score-reference.js";

const execFile = promisify(execFileCallback);
const MAX_PATCH_BYTES = 268_435_456;

export interface ScoreInput {
  checkout: string;
  startSha: string;
  subjectRepo: string;
  referenceSha?: string;
  folder: string;
  env: NodeJS.ProcessEnv;
}

/** Writes `diff.patch`, and `reference.json` when the task has a `reference_sha`, into the cell's results folder; what the reference says is returned for `cell.json`. The agent's whole change since `startSha` (commits, staged, unstaged and new files, not ignored ones) is read through a temporary index so the checkout's own is left alone. */
export async function scoreCell(input: ScoreInput): Promise<Reference | undefined> {
  const { checkout, startSha, referenceSha, folder } = input;
  const scratch = await mkdtemp(join(tmpdir(), "floor-score-"));
  const scoped = { ...input.env, GIT_INDEX_FILE: join(scratch, "index") };
  const git = (args: string[]) => execFile("git", ["-C", checkout, ...args], { env: scoped, maxBuffer: MAX_PATCH_BYTES });

  try {
    await git(["read-tree", "HEAD"]);
    await git(["add", "-A"]);
    const { stdout } = await git(["diff", "--cached", "--binary", startSha]);

    await writeFile(join(folder, "diff.patch"), stdout);
    if (referenceSha === undefined) return undefined;

    const reference = await referenceOf({ checkout, subjectRepo: input.subjectRepo, startSha, referenceSha, env: input.env }, scoped);

    await writeFile(join(folder, "reference.json"), `${JSON.stringify(reference, null, 2)}\n`);

    return reference;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
