import { execFile } from "node:child_process";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import type { CellResult } from "../../protocol.js";
import { cellCheckoutOf, type CellCheckoutInput } from "./cell-checkout.js";
import { fetchPushedBranchOf, type PushedBranch } from "./cluster-checkout.js";

const run = promisify(execFile);

export interface ClusterFetchInput extends Omit<CellCheckoutInput, "setup"> {
  setup?: string | undefined;
  /** The commits of the subject the scorers read: the reference commits of the task. */
  referenceShas: string[];
  branch: string;
}

/** Makes the cell's checkout at `start_sha`, as for a local cell, and fetches the branch the agent pushed into it. */
export async function fetchClusterCellOf(input: ClusterFetchInput): Promise<{ checkout: string; pushed: PushedBranch }> {
  const { root, experiment, version, task, arm, replicate, startSha, repo, setup, env, branch } = input;

  try {
    const mirror = await mirrorOf(input);
    const checkout = await cellCheckoutOf({ root, experiment, version, task, arm, replicate, startSha, repo: mirror, setup, env });
    const pushed = await fetchPushedBranchOf({ checkout, repo, branch, startSha, env });

    return { checkout, pushed };
  } catch (cause) {
    const { stderr, message } = cause as { stderr?: string; message: string };

    return { checkout: "", pushed: { kind: "failed", message: (stderr || message).trim() } };
  }
}

/** The bare repository of the experiment that holds the subject's commits the scorers read. */
export function mirrorFolderOf(root: string, experiment: string): string {
  return join(root, experiment, "subject.git");
}

/** The subject repository's commits the scorers need, in a bare repository of the experiment, so they run `git -C` on a folder whatever `repo` is. */
async function mirrorOf({ root, experiment, repo, startSha, referenceShas, env }: ClusterFetchInput): Promise<string> {
  const folder = mirrorFolderOf(root, experiment);

  await mkdir(folder, { recursive: true });
  await run("git", ["init", "--bare", "-q", folder], { env });
  await run("git", ["-C", folder, "fetch", "-q", repo, startSha, ...referenceShas], { env });

  return folder;
}

/** The cell as it stays when its branch was not fetched: an `error` for a branch never pushed, else `done` with `score_error`. */
export function unscoredClusterCellOf(cell: CellResult, pushed: Exclude<PushedBranch, { kind: "fetched" }>, { startSha, branch }: { startSha: string; branch: string }): CellResult {
  if (pushed.kind === "missing") {
    const failed: CellResult = { ...cell, state: "error", reason: `the agent pushed no branch ${branch}` };

    delete failed.outcome;

    return failed;
  }

  return { ...cell, score_error: pushed.kind === "not-descended" ? `the pushed branch does not start at ${startSha}` : pushed.message };
}

/** `unscoredClusterCellOf`, written to `cell.json` beside the transcript; a fetched branch leaves the cell and its folder as they are. */
export function storedUnscoredClusterCellOf(folder: string, cell: CellResult, pushed: PushedBranch, place: { startSha: string; branch: string }): CellResult {
  if (pushed.kind === "fetched") return cell;
  const result = unscoredClusterCellOf(cell, pushed, place);

  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "cell.json.tmp"), JSON.stringify(result, null, 2));
  renameSync(join(folder, "cell.json.tmp"), join(folder, "cell.json"));

  return result;
}
