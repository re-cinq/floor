import { execFile } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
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
  await run("git", ["rev-parse", "--git-dir"], { cwd: repo, env }).catch(() => {
    throw new Error(`${repo} is not a git repository`);
  });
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

export interface CellCheckoutInput extends PreparedCheckoutInput {
  version: string;
  arm: string;
  replicate: number;
}

/** The cell's own checkout `<root>/<experiment>/<version>/<task>/<arm>/rep-<n>/`, copied from the prepared one. */
export async function cellCheckoutOf({ version, arm, replicate, ...prepare }: CellCheckoutInput): Promise<string> {
  const prepared = await preparedCheckoutOf(prepare);
  const folder = join(prepare.root, prepare.experiment, version, prepare.task, arm, `rep-${replicate}`);

  cpSync(prepared, folder, { recursive: true });

  return folder;
}

const INSTRUCTION_FILES = ["CLAUDE.md", "AGENTS.md", "GEMINI.md"];

/** The first instruction file the agent would read from a folder above `root`, if any. */
export function instructionFileAboveOf(root: string): string | undefined {
  const parent = dirname(root);
  const found = INSTRUCTION_FILES.map((name) => join(parent, name)).find((file) => existsSync(file));

  return found ?? (parent === root ? undefined : instructionFileAboveOf(parent));
}
