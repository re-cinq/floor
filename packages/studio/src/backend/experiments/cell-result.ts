import { readAgentVerdict } from "@re-cinq/floor-assembly-lines";
import type { CellResult, RunLine } from "../../protocol.js";
import type { RunEnding } from "../../run/run-records.js";
import { lastResultLine } from "../../run/result-line.js";

export interface CellResultInput {
  cell: Pick<CellResult, "task" | "arm" | "replicate" | "permission" | "fingerprint">;
  ending: RunEnding;
  lines: RunLine[];
  outcomes: readonly string[];
  wallMs: number;
  startedAt: string;
}

type StatedResult = ReturnType<typeof lastResultLine>;

/** What one cell came to: `error` when the agent could not finish or stated no outcome, else `done` with the outcome it stated. */
export function cellResultOf(input: CellResultInput): CellResult {
  const { cell, ending, lines, wallMs, startedAt } = input;
  const stated = lastResultLine(lines);
  const reason = failureReasonOf(input, stated);

  return {
    ...cell,
    ...(reason === undefined ? { state: "done" as const, outcome: ending.outcome } : { state: "error" as const, reason }),
    produced: ending.produced ?? [],
    exit_code: ending.exitCode,
    ...optional("cost_usd", amountOf(stated?.total_cost_usd)),
    ...optional("turns", amountOf(stated?.num_turns)),
    ...optional("tokens", tokensOf(stated?.usage)),
    wall_ms: wallMs,
    started_at: startedAt,
  };
}

/** Why the cell is an error, or undefined when the agent finished and stated an outcome. */
function failureReasonOf({ ending, lines, outcomes }: CellResultInput, stated: StatedResult): string | undefined {
  if (ending.exitCode === null) {
    return "cancelled";
  }

  return failed(ending.exitCode, stated, outcomes) ? (resultTextOf(stated) ?? lastStderrOf(lines) ?? `exit code ${ending.exitCode}`) : undefined;
}

function failed(exitCode: number, stated: StatedResult, outcomes: readonly string[]): boolean {
  const silent = readAgentVerdict(stated?.result, outcomes).spoke === "nothing";

  return exitCode !== 0 || stated?.is_error === true || silent;
}

function resultTextOf(stated: StatedResult): string | undefined {
  const text = stated?.result;

  return typeof text === "string" && text !== "" ? text : undefined;
}

function lastStderrOf(lines: RunLine[]): string | undefined {
  const spoken = lines.filter(({ stream, text }) => stream === "stderr" && text.trim() !== "");
  const last = spoken.at(-1);

  return last?.text.trim();
}

function optional<K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> {
  return value === undefined ? {} : ({ [key]: value } as Record<K, V>);
}

function amountOf(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function tokensOf(usage: unknown): { input: number; output: number } | undefined {
  const { input_tokens: input, output_tokens: output } = (usage ?? {}) as Record<string, unknown>;

  return typeof input === "number" && typeof output === "number" ? { input, output } : undefined;
}
