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

function lastStderrOf(lines: RunLine[]): string | undefined {
  return lines.filter(({ stream, text }) => stream === "stderr" && text.trim() !== "").at(-1)?.text.trim();
}

function amountOf(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function tokensOf(usage: unknown): { input: number; output: number } | undefined {
  const { input_tokens: input, output_tokens: output } = (usage ?? {}) as Record<string, unknown>;

  return typeof input === "number" && typeof output === "number" ? { input, output } : undefined;
}

/** What one cell came to: `error` when the agent could not finish or stated no outcome, else `done` with the outcome it stated. */
export function cellResultOf({ cell, ending, lines, outcomes, wallMs, startedAt }: CellResultInput): CellResult {
  const stated = lastResultLine(lines);
  const spoke = readAgentVerdict(stated?.result, outcomes).spoke !== "nothing";
  const failure = ending.exitCode === null || ending.exitCode !== 0 || stated?.is_error === true || !spoke;
  const text = typeof stated?.result === "string" && stated.result !== "" ? stated.result : undefined;
  const reason = ending.exitCode === null ? "cancelled" : (text ?? lastStderrOf(lines) ?? `exit code ${ending.exitCode}`);
  const cost = amountOf(stated?.total_cost_usd);
  const turns = amountOf(stated?.num_turns);
  const tokens = tokensOf(stated?.usage);

  return {
    ...cell,
    state: failure ? "error" : "done",
    ...(failure ? { reason } : { outcome: ending.outcome }),
    produced: ending.produced ?? [],
    exit_code: ending.exitCode,
    ...(cost === undefined ? {} : { cost_usd: cost }),
    ...(turns === undefined ? {} : { turns }),
    ...(tokens === undefined ? {} : { tokens }),
    wall_ms: wallMs,
    started_at: startedAt,
  };
}
