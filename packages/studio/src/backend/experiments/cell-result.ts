import { readAgentVerdict } from "@re-cinq/floor-assembly-lines";
import type { CellResult, RunLine } from "../../protocol.js";
import type { RunEnding } from "../../run/run-records.js";
import { runEndOf, type RunEnd } from "../../run/run-end.js";

export interface CellResultInput {
  cell: Pick<CellResult, "task" | "arm" | "replicate" | "permission" | "fingerprint">;
  ending: RunEnding;
  lines: RunLine[];
  outcomes: readonly string[];
  wallMs: number;
  startedAt: string;
}

/** What one cell came to: `error` when the agent could not finish or stated no outcome, else `done` with the outcome it stated. */
export function cellResultOf(input: CellResultInput): CellResult {
  const { cell, ending, lines, wallMs, startedAt } = input;
  const stated = runEndOf(lines);
  const reason = failureReasonOf(input, stated);

  return {
    ...cell,
    ...(reason === undefined ? { state: "done" as const, outcome: ending.outcome } : { state: "error" as const, reason }),
    produced: ending.produced ?? [],
    exit_code: ending.exitCode,
    ...optional("cost_usd", amountOf(stated?.costUsd)),
    ...optional("turns", amountOf(stated?.turns)),
    ...optional("tokens", tokensOf(stated?.usage)),
    wall_ms: wallMs,
    started_at: startedAt,
  };
}

/** Why the cell is an error, or undefined when the agent finished and stated an outcome. */
function failureReasonOf({ ending, lines, outcomes }: CellResultInput, stated: RunEnd | undefined): string | undefined {
  const { exitCode, error = "cancelled" } = ending;

  if (exitCode === null) return error;
  if (!failed(exitCode, stated, outcomes)) return undefined;

  return stated?.answer ?? lastStderrOf(lines, `exit code ${exitCode}`);
}

function failed(exitCode: number, stated: RunEnd | undefined, outcomes: readonly string[]): boolean {
  const silent = readAgentVerdict(stated?.answer, outcomes).spoke === "nothing";

  return exitCode !== 0 || stated?.failed === true || silent;
}

function lastStderrOf(lines: RunLine[], whenSilent: string): string {
  const spoken = lines.filter(({ stream, text }) => stream === "stderr" && text.trim() !== "");
  const last = spoken.at(-1);

  return last?.text.trim() ?? whenSilent;
}

function optional<K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> {
  return value === undefined ? {} : ({ [key]: value } as Record<K, V>);
}

function amountOf(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/** `input` is all the agent read, from the cache or not, so that vendors who count the cache apart compare with those who do not. */
function tokensOf(usage: unknown): { input: number; output: number } | undefined {
  const counts = (usage ?? {}) as Record<string, unknown>;
  const fresh = amountOf(counts.input_tokens);
  const output = amountOf(counts.output_tokens);

  if (fresh === undefined || output === undefined) return undefined;
  const cached = [counts.cache_read_input_tokens, counts.cache_creation_input_tokens].map((count) => amountOf(count) ?? 0);

  return { input: cached.reduce((sum, count) => sum + count, fresh), output };
}
