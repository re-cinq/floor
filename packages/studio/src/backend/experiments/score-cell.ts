import { execFile as execFileCallback } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execFile = promisify(execFileCallback);
const MAX_PATCH_BYTES = 268_435_456;

/** The agent's whole change since `startSha`: commits, staged, unstaged and new files, not ignored ones, read through a temporary index so the checkout's own is left alone. */
export async function diffPatchOf(checkout: string, startSha: string, env: NodeJS.ProcessEnv): Promise<string> {
  const scratch = await mkdtemp(join(tmpdir(), "floor-score-"));
  const scoped = { ...env, GIT_INDEX_FILE: join(scratch, "index") };
  const git = (args: string[]) => execFile("git", ["-C", checkout, ...args], { env: scoped, maxBuffer: MAX_PATCH_BYTES });

  try {
    await git(["read-tree", "HEAD"]);
    await git(["add", "-A"]);
    const { stdout } = await git(["diff", "--cached", "--binary", startSha]);

    return stdout;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

/** Writes `diff.patch` into the cell's results folder. */
export async function scoreCell(input: { checkout: string; startSha: string; folder: string; env: NodeJS.ProcessEnv }): Promise<void> {
  await writeFile(join(input.folder, "diff.patch"), await diffPatchOf(input.checkout, input.startSha, input.env));
}
