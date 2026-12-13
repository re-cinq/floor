// Scores a finished cell with the subject's own checks, run on a copy of the cell's checkout.
import { runProcess } from "@floor/agent-runner";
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

/** Runs one command; at its limit everything it started is stopped with it. */
async function run(command: string, { copy, env, timeoutMinutes = DEFAULT_TIMEOUT_MINUTES }: { copy: string; env: NodeJS.ProcessEnv; timeoutMinutes?: number }): Promise<Ran> {
  const output = { tail: "" };
  const limit = { passed: false };
  const started = Date.now();
  const running = runProcess({ command: ["sh", "-c", command], folder: copy, env: env as Record<string, string> }, ({ text }) => {
    output.tail = `${output.tail}${text}\n`.slice(-TAIL_LENGTH - 1);
  });
  const timers = [
    setTimeout(() => {
      limit.passed = true;
      running.cancel();
    }, timeoutMinutes * MINUTE_MS),
    setTimeout(() => running.cancel("SIGKILL"), timeoutMinutes * MINUTE_MS + GRACE_MS),
  ];
  const { exitCode } = await running.done;

  timers.forEach(clearTimeout);

  return { passed: exitCode === 0 && !limit.passed, timedOut: limit.passed, exitCode: limit.passed ? null : exitCode, tail: output.tail.slice(0, -1), wallMs: Date.now() - started };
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
