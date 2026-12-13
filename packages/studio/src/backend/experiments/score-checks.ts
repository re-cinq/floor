// Scores a finished cell with the subject's own checks, run on a copy of the cell's checkout.
import { readFileSync } from "node:fs";
import { cp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { checksScoreSchema, type ChecksScore } from "../../protocol.js";
import { shellRunOf } from "./shell-run.js";

const MINUTE_MS = 60_000;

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
  /** Aborted when Studio closes: the running check is stopped and no `checks.json` is written. */
  stopping?: AbortSignal;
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

type Place = Pick<ChecksInput, "copy" | "env" | "stopping">;

async function scoreOnCopy(input: ChecksInput): Promise<ChecksScore> {
  const { setup, checks } = input;

  if (setup === undefined) return { checks: await runAll(checks, input) };

  const ran = await timedRun(setup, input);
  const setupScore = { passed: ran.passed, tail: ran.tail, wall_ms: ran.wallMs };

  return { setup: setupScore, checks: ran.passed ? await runAll(checks, input) : [] };
}

async function runAll(checks: Check[], place: Place): Promise<ChecksScore["checks"]> {
  const scores: ChecksScore["checks"] = [];

  for (const check of checks) {
    const ran = await timedRun(check.command, place, check.timeout_minutes);

    scores.push({ name: check.name, passed: ran.passed, timed_out: ran.timedOut, exit_code: ran.exitCode, tail: ran.tail, wall_ms: ran.wallMs });
  }

  return scores;
}

async function timedRun(command: string, { copy, env, stopping }: Place, timeoutMinutes?: number) {
  const started = Date.now();
  const ran = await shellRunOf({ command, folder: copy, env, ...(timeoutMinutes === undefined ? {} : { timeoutMs: timeoutMinutes * MINUTE_MS }), ...(stopping === undefined ? {} : { stopping }) });

  return { ...ran, wallMs: Date.now() - started };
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
