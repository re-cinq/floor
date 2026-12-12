import { execFile } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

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

  mkdirSync(folder, { recursive: true });
  await git("init", "-q");
  await git("fetch", "-q", repo, startSha);
  await git("checkout", "-q", "-b", `task/${task}`, "FETCH_HEAD");
  if (setup) await run("sh", ["-c", setup], { cwd: folder, env });

  return folder;
}
