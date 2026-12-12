import { execFile } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const SETUP_OUTPUT_TAIL = 2000;

export interface PreparedCheckoutInput {
  root: string;
  experiment: string;
  task: string;
  startSha: string;
  repo: string;
  setup?: string;
  env: NodeJS.ProcessEnv;
}

/** The folder `<root>/<experiment>/prepared/<task>-<start_sha>/`: the start commit alone, on `task/<task>`, with no remote, after `setup` ran in it. */
export async function preparedCheckoutOf({ root, experiment, task, startSha, repo, setup, env }: PreparedCheckoutInput): Promise<string> {
  const folder = join(root, experiment, "prepared", `${task}-${startSha}`);
  const git = (...args: string[]) => run("git", args, { cwd: folder, env });

  if (existsSync(folder)) return folder;
  mkdirSync(folder, { recursive: true });
  await git("init", "-q");
  await git("fetch", "-q", repo, startSha);
  await git("checkout", "-q", "-b", `task/${task}`, "FETCH_HEAD");
  if (setup) await run("sh", ["-c", setup], { cwd: folder, env }).catch((error: { stdout?: string; stderr?: string }) => {
    rmSync(folder, { recursive: true, force: true });
    throw new Error(`setup failed: ${`${error.stdout ?? ""}${error.stderr ?? ""}`.slice(-SETUP_OUTPUT_TAIL)}`);
  });

  return folder;
}
