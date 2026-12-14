import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const NO_MATCHING_REF = 2;

export interface PushedBranchInput {
  /** A checkout holding `startSha`, which the pushed branch is fetched into. */
  checkout: string;
  repo: string;
  branch: string;
  startSha: string;
  env: NodeJS.ProcessEnv;
}

/** What came of looking for the branch the agent pushed: it is now checked out detached, was never pushed, does not start at `startSha`, or could not be fetched, with git's message. */
export type PushedBranch = { kind: "fetched" } | { kind: "missing" } | { kind: "not-descended" } | { kind: "failed"; message: string };

/** Fetches the cell's branch from `repo` into its checkout and checks it out detached. */
export async function fetchPushedBranchOf({ checkout, repo, branch, startSha, env }: PushedBranchInput): Promise<PushedBranch> {
  const git = (...args: string[]) => run("git", ["-C", checkout, ...args], { env });

  try {
    const listed = await run("git", ["ls-remote", "--exit-code", "--heads", repo, branch], { env }).then(
      () => true,
      (cause: { code?: number }) => {
        if (cause.code === NO_MATCHING_REF) return false;
        throw cause;
      },
    );

    if (!listed) return { kind: "missing" };
    await git("fetch", "-q", repo, branch);
    await git("checkout", "-q", "--detach", "FETCH_HEAD");
    const descended = await git("merge-base", "--is-ancestor", startSha, "HEAD").then(
      () => true,
      () => false,
    );

    return descended ? { kind: "fetched" } : { kind: "not-descended" };
  } catch (cause) {
    const { stderr, message } = cause as { stderr?: string; message: string };

    return { kind: "failed", message: (stderr || message).trim() };
  }
}
