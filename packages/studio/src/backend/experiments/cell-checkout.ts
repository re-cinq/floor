import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, rename, rm } from "node:fs/promises";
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

const preparing = new Map<string, Promise<string>>();

/** The folder `<root>/<experiment>/prepared/<task>-<start_sha>/`: the start commit alone, on `task/<task>`, with no remote, after `setup` ran in it. Cells that ask while it is being made wait for the same one. */
export async function preparedCheckoutOf(input: PreparedCheckoutInput): Promise<string> {
  const folder = join(input.root, input.experiment, "prepared", `${input.task}-${input.startSha}`);

  if (existsSync(folder)) return folder;
  const underway = preparing.get(folder) ?? prepare(folder, input).finally(() => preparing.delete(folder));

  preparing.set(folder, underway);

  return underway;
}

/** Makes the checkout beside its folder and moves it there once it is whole, so one that failed or was cut short is never taken for a prepared one. */
async function prepare(folder: string, { task, startSha, repo, setup, env }: PreparedCheckoutInput): Promise<string> {
  const draft = `${folder}.draft`;
  const git = (...args: string[]) => run("git", args, { cwd: draft, env });

  await run("git", ["rev-parse", "--git-dir"], { cwd: repo, env }).catch(() => {
    throw new Error(`${repo} is not a git repository`);
  });
  await rm(draft, { recursive: true, force: true });
  await mkdir(draft, { recursive: true });

  try {
    await git("init", "-q");
    await git("fetch", "-q", repo, startSha);
    await git("checkout", "-q", "-b", `task/${task}`, "FETCH_HEAD");
    if (setup) await runSetup(setup, draft, env);
    await rename(draft, folder);
  } finally {
    await rm(draft, { recursive: true, force: true });
  }

  return folder;
}

async function runSetup(setup: string, folder: string, env: NodeJS.ProcessEnv): Promise<void> {
  await run("sh", ["-c", setup], { cwd: folder, env, maxBuffer: Infinity }).catch(({ stdout = "", stderr = "" }: { stdout?: string; stderr?: string }) => {
    throw new Error(`setup failed: ${`${stdout}${stderr}`.slice(-SETUP_OUTPUT_TAIL)}`);
  });
}

export interface CellCheckoutInput extends PreparedCheckoutInput {
  version: string;
  arm: string;
  replicate: number;
}

/** The cell's own checkout folder: `<root>/<experiment>/<version>/<task>/<arm>/rep-<n>/`. */
export function cellCheckoutFolderOf({ root, experiment, version, task, arm, replicate }: Omit<CellCheckoutInput, "startSha" | "repo" | "setup" | "env">): string {
  return join(root, experiment, version, task, arm, `rep-${replicate}`);
}

/** The folder the cell's agent runs in, beside its checkout. */
export function cellRunFolderOf(checkout: string): string {
  return `${checkout}.run`;
}

/** The home codex gets for the cell, beside its checkout. */
export function cellCodexHomeOf(checkout: string): string {
  return `${checkout}.codex`;
}

/** The cell's own checkout, copied from the prepared one over whatever an interrupted run left. */
export async function cellCheckoutOf(input: CellCheckoutInput): Promise<string> {
  const prepared = await preparedCheckoutOf(input);
  const folder = cellCheckoutFolderOf(input);

  await Promise.all([folder, cellRunFolderOf(folder), cellCodexHomeOf(folder)].map((left) => rm(left, { recursive: true, force: true })));
  await cp(prepared, folder, { recursive: true, verbatimSymlinks: true });

  return folder;
}

const INSTRUCTION_FILES = ["CLAUDE.md", "AGENTS.md", "GEMINI.md"];

/** The first instruction file the agent would read from a folder above `folder`, if any. */
export function instructionFileAboveOf(folder: string): string | undefined {
  const parent = dirname(folder);
  const found = INSTRUCTION_FILES.map((name) => join(parent, name)).find((file) => existsSync(file));

  return found ?? (parent === folder ? undefined : instructionFileAboveOf(parent));
}
