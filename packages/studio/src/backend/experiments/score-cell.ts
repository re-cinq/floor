import { execFile as execFileCallback } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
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
}

/** Writes `diff.patch`, and `reference.json` when the task has a `reference_sha`, into the cell's results folder; what the reference says is returned for `cell.json`. The agent's whole change since `startSha` (commits, staged, unstaged and new files, not ignored ones) is read through a temporary index so the checkout's own is left alone. Git writes the patch itself, so a file in another encoding keeps its bytes. */
export async function scoreCell(input: ScoreInput): Promise<Reference | undefined> {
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
