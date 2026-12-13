import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentCommand, runProcess, vendorOf, type AgentCommandSettings } from "@floor/agent-runner";
import { z } from "zod";
import type { RunLine } from "../../protocol.js";
import { runEndOf } from "../../run/run-end.js";
import { parseJsonText } from "../parse-json-text.js";

const JUDGE_TIMEOUT_MS = 600_000;
const BEST_GRADE = 5;
const COST_DECIMALS = 6;

const gradeSchema = z.number().int().min(1).max(BEST_GRADE);
const replySchema = z.object({ correctness: gradeSchema, completeness: gradeSchema, closeness: gradeSchema.optional(), rationale: z.string() });

/* eslint-disable @typescript-eslint/naming-convention -- judge.json spells its keys in snake_case */
export type Judge = ({ model: string } & z.infer<typeof replySchema>) | { model: string; error: string };
export type JudgeResult = Judge & { cost_usd?: number };
/* eslint-enable @typescript-eslint/naming-convention */

export interface JudgeInput {
  model: string;
  effort?: string;
  prompt: string;
  /** Whether the task has a reference, so `closeness` is asked for and kept. */
  reference: boolean;
  env: NodeJS.ProcessEnv;
  timeoutMs?: number;
  /** Aborted when Studio closes: the judge is stopped, and judging throws the signal's reason. */
  stopping?: AbortSignal;
}

/** Grades one cell: the judge answers in an empty temporary folder, once more when its reply does not fit; the cost adds up both tries. A judge that cannot grade gives an `error`. */
export async function judgeOf(input: JudgeInput): Promise<JudgeResult> {
  const first = await tryOnce(input, input.prompt);
  if (first.kind !== "refused") return resultOf(input, first, first.cost);

  const second = await tryOnce(input, `${input.prompt}\n\nYour last reply was refused: ${first.reason}`);
  const cost = sumOf(first.cost, second.cost);
  if (second.kind !== "refused") return resultOf(input, second, cost);

  return resultOf(input, { kind: "failed", error: `the judge's answer could not be read: ${second.reason}` }, cost);
}

type Attempt =
  | { kind: "graded"; reply: z.infer<typeof replySchema>; cost?: number }
  | { kind: "refused"; reason: string; cost?: number }
  | { kind: "failed"; error: string; cost?: number };

function resultOf({ model, reference }: JudgeInput, attempt: Attempt, cost: number | undefined): JudgeResult {
  const withCost = cost === undefined ? {} : { cost_usd: cost };

  if (attempt.kind === "graded") {
    const { closeness, ...grades } = attempt.reply;

    return { model, ...grades, ...(reference && closeness !== undefined ? { closeness } : {}), ...withCost };
  }

  return { model, error: attempt.kind === "failed" ? attempt.error : attempt.reason, ...withCost };
}

function sumOf(left: number | undefined, right: number | undefined): number | undefined {
  return left === undefined && right === undefined ? undefined : Number(((left ?? 0) + (right ?? 0)).toFixed(COST_DECIMALS));
}

async function tryOnce(input: JudgeInput, prompt: string): Promise<Attempt> {
  const folder = await mkdtemp(join(tmpdir(), "floor-judge-"));

  try {
    return attemptOf(await runJudge(input, prompt, folder));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

interface JudgeRun {
  lines: RunLine[];
  ending: Awaited<ReturnType<typeof runProcess>["done"]>;
  timedOut: boolean;
}

async function runJudge({ model, effort, env, stopping, timeoutMs = JUDGE_TIMEOUT_MS }: JudgeInput, prompt: string, folder: string): Promise<JudgeRun> {
  const settings: AgentCommandSettings = { model, ...(effort === undefined ? {} : { effort: effort as AgentCommandSettings["effort"] }) };
  const lines: RunLine[] = [];
  const running = runProcess({ command: agentCommand({ vendor: vendorOf(model), settings, permission: "acceptEdits" }), input: prompt, folder, env: env as Record<string, string> }, (line) => lines.push(line));
  const stopped = { timedOut: false };
  const timer = setTimeout(() => {
    stopped.timedOut = true;
    running.cancel();
  }, timeoutMs);
  const stop = () => running.cancel();

  stopping?.addEventListener("abort", stop);
  const ending = await running.done.finally(() => clearTimeout(timer));

  stopping?.removeEventListener("abort", stop);
  stopping?.throwIfAborted();

  return { lines, ending, timedOut: stopped.timedOut };
}

function attemptOf(run: JudgeRun): Attempt {
  const error = failureOf(run);
  if (error !== undefined) return { kind: "failed", error };

  const end = runEndOf(run.lines);
  const reply = replyOf(end?.answer ?? "");
  const cost = end?.costUsd;

  return "reason" in reply ? { kind: "refused", reason: reply.reason, cost } : { kind: "graded", reply: reply.reply, cost };
}

function failureOf({ ending, timedOut }: JudgeRun): string | undefined {
  if (timedOut) return "the judge took more than 10 minutes";

  return ending.error ?? (ending.exitCode === 0 ? undefined : `the judge ended with exit code ${String(ending.exitCode)}`);
}

function replyOf(text: string): { reply: z.infer<typeof replySchema> } | { reason: string } {
  const unfenced = /^```(?:json)?\s*\n([\s\S]*?)\n```$/.exec(text.trim())?.[1] ?? text;
  const json = parseJsonText<unknown>(unfenced);
  const parsed = replySchema.safeParse(json);

  if (parsed.success) return { reply: parsed.data };
  if (json === null || typeof json !== "object") return { reason: "the reply is not a JSON object" };

  return { reason: issuesOf(parsed.error) };
}

function issuesOf({ issues }: z.ZodError): string {
  return issues.map(({ path, message }) => `${path.join(".")}: ${message}`).join("; ");
}
