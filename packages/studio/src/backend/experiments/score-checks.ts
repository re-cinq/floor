// Scores a finished cell with the subject's own checks, run on a copy of the cell's checkout.
import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { cp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { checksScoreSchema, type ChecksScore } from "../../protocol.js";

const TAIL_LENGTH = 4000;
const MINUTE_MS = 60_000;
const DEFAULT_TIMEOUT_MINUTES = 15;
const GRACE_MS = 5000;

/* eslint-disable @typescript-eslint/naming-convention -- the experiment file spells this key in snake_case */
export interface Check {
  name: string;
  command: string;
  timeout_minutes?: number;
}
/* eslint-enable @typescript-eslint/naming-convention */

export interface ChecksInput {
  /** The cell's checkout, which is never touched. */
  checkout: string;
  /** Where the copy the checks run on is made; it is removed afterwards. */
  copy: string;
  /** The cell's results folder, where `checks.json` goes. */
  folder: string;
  env: NodeJS.ProcessEnv;
  setup?: string;
  checks: Check[];
}

interface Ran {
  passed: boolean;
  timedOut: boolean;
  exitCode: number | null;
  tail: string;
  wallMs: number;
}

/** Runs `setup`, then each check with `sh -c` in file order, on a copy of the checkout, and writes `checks.json`. A failed setup leaves no check run. */
export async function scoreChecks(input: ChecksInput): Promise<ChecksScore> {
  await rm(input.copy, { recursive: true, force: true });

  try {
    await cp(input.checkout, input.copy, { recursive: true, verbatimSymlinks: true });

    const score = await scoreOnCopy(input);

    await writeFile(join(input.folder, "checks.json"), `${JSON.stringify(score, null, 2)}\n`);

    return score;
  } finally {
    await rm(input.copy, { recursive: true, force: true });
  }
}

async function scoreOnCopy({ copy, env, setup, checks }: ChecksInput): Promise<ChecksScore> {
  if (setup === undefined) return { checks: await runAll(checks, copy, env) };

  const ran = await run(setup, { copy, env });
  const setupScore = { passed: ran.passed, tail: ran.tail, wall_ms: ran.wallMs };

  return { setup: setupScore, checks: ran.passed ? await runAll(checks, copy, env) : [] };
}

async function runAll(checks: Check[], copy: string, env: NodeJS.ProcessEnv): Promise<ChecksScore["checks"]> {
  const scores: ChecksScore["checks"] = [];

  for (const check of checks) {
    const ran = await run(check.command, { copy, env, timeoutMinutes: check.timeout_minutes });

    scores.push({ name: check.name, passed: ran.passed, timed_out: ran.timedOut, exit_code: ran.exitCode, tail: ran.tail, wall_ms: ran.wallMs });
  }

  return scores;
}

/** Runs one command; at its limit everything it started is stopped with it. The tail is the output as it came, stdout and stderr in the order they arrived. */
async function run(command: string, { copy, env, timeoutMinutes = DEFAULT_TIMEOUT_MINUTES }: { copy: string; env: NodeJS.ProcessEnv; timeoutMinutes?: number }): Promise<Ran> {
  const output = { tail: "" };
  const child = spawn("sh", ["-c", command], { cwd: copy, env, stdio: ["ignore", "pipe", "pipe"], detached: true });

  const keep = (chunk: Buffer) => {
    output.tail = `${output.tail}${chunk.toString()}`.slice(-TAIL_LENGTH);
  };

  child.stdout.on("data", keep);
  child.stderr.on("data", keep);
  const closed = new Promise<number | null>((resolve) => {
    child.on("error", (cause) => {
      keep(Buffer.from(cause.message));
      resolve(null);
    });
    child.on("close", resolve);
  });
  const limit = { passed: false };
  const timers = limitTimersOf(killerOf(child), limit, timeoutMinutes);
  const started = Date.now();
  const exitCode = await closed;

  timers.forEach(clearTimeout);

  return { passed: exitCode === 0 && !limit.passed, timedOut: limit.passed, exitCode: limit.passed ? null : exitCode, tail: output.tail, wallMs: Date.now() - started };
}

/** Stops the process group of `child`; a group that has already ended is not an error. */
function killerOf(child: ChildProcess): (signal: NodeJS.Signals) => void {
  return (signal) => {
    try {
      process.kill(-(child.pid ?? 0), signal);
    } catch {
      // the group has already ended
    }
  };
}

/** Timers that stop the group at its limit, `limit.passed` turning true when the limit was reached; the second one is the hard stop. */
function limitTimersOf(kill: (signal: NodeJS.Signals) => void, limit: { passed: boolean }, timeoutMinutes: number): NodeJS.Timeout[] {
  return [
    setTimeout(() => {
      limit.passed = true;
      kill("SIGTERM");
    }, timeoutMinutes * MINUTE_MS),
    setTimeout(() => kill("SIGKILL"), timeoutMinutes * MINUTE_MS + GRACE_MS),
  ];
}

/** The checks score on disk in `folder`, or nothing when it is missing or holds an error. */
export function storedChecksOf(folder: string): { checks?: ChecksScore } {
  try {
    const parsed = checksScoreSchema.safeParse(JSON.parse(readFileSync(join(folder, "checks.json"), "utf8")));

    return parsed.success ? { checks: parsed.data } : {};
  } catch {
    return {};
  }
}
