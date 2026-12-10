// Gemini's `--output-format stream-json` events, read for a person. A tool call and its answer, paired by tool_id, show as one row; the result line is the sum of the run.
import type { RunOutput } from "./use-run";
import { asFields, durationLabel, parsedEvent, resultLine, toolEntryWithResult, toolInput, toolSummary, type Fields, type TranscriptEntry } from "./transcript-shared";

/** Gemini's tools that give the same input as one of Claude's, by Claude's name. */
const CLAUDE_TOOL_NAMES: Record<string, string> = { write_file: "Write", replace: "Edit", run_shell_command: "Bash" };
const GEMINI_EVENT_TYPES = ["init", "message", "tool_use", "tool_result"];

export function isGeminiEvent(event: Fields): boolean {
  const isRunResult = event.type === "result" && (event.status !== undefined || event.stats !== undefined);

  return isRunResult || GEMINI_EVENT_TYPES.includes(String(event.type));
}

/** The tool_result events by the tool_id of the call they answer, and the ids of the calls. */
export interface GeminiAnswers {
  results: Map<string, Fields>;
  callIds: Set<string>;
}

export function geminiAnswersOf(lines: readonly RunOutput[]): GeminiAnswers {
  const events = lines.map((line) => parsedEvent(line.text));
  const results = events.filter((event) => event?.type === "tool_result");
  const calls = events.filter((event) => event?.type === "tool_use");

  return { results: new Map(results.map((event) => [String(event?.tool_id), asFields(event)])), callIds: new Set(calls.map((event) => String(event?.tool_id))) };
}

/** Gemini streams its words in pieces; adjacent assistant pieces become one line. */
export function withJoinedAssistantPieces(lines: readonly RunOutput[]): RunOutput[] {
  return lines.reduce<RunOutput[]>((joined, line) => {
    const previous = joined.at(-1);
    const previousPiece = previous && assistantPiece(previous);
    const piece = assistantPiece(line);
    if (!previousPiece || !piece) return [...joined, line];

    return [...joined.slice(0, -1), { stream: line.stream, text: JSON.stringify({ ...previousPiece, content: String(previousPiece.content) + String(piece.content) }) }];
  }, []);
}

function assistantPiece(line: RunOutput): Fields | undefined {
  if (line.stream !== "stdout") return undefined;
  const event = parsedEvent(line.text);

  return event?.type === "message" && event.role === "assistant" ? event : undefined;
}

export function geminiEntries(event: Fields, answers: GeminiAnswers): TranscriptEntry[] {
  if (event.type === "init") return [{ kind: "system", text: `session · ${String(event.model)}`, json: JSON.stringify(event, null, 2) }];
  if (event.type === "message") return [{ kind: event.role === "assistant" ? "said" : "user", text: String(event.content) }];
  if (event.type === "result") return [{ kind: "result", text: resultSummary(event) }];

  return toolEntries(event, answers);
}

function toolEntries(event: Fields, answers: GeminiAnswers): TranscriptEntry[] {
  if (event.type === "tool_result") return isUnmatchedFailure(event, answers) ? [{ kind: "error", text: String(asFields(event.error).message) }] : [];

  const parameters = asFields(event.parameters);
  const answer = answers.results.get(String(event.tool_id));
  const name = String(event.tool_name);
  const summary = toolSummary(name, parameters, undefined);
  const input = toolInput(CLAUDE_TOOL_NAMES[name] ?? name, parameters, undefined);
  if (isSilentSuccess(answer)) return [{ kind: "tool", summary, input, preview: "(no output)" }];

  return [toolEntryWithResult({ summary, input, result: answerText(answer), isError: answer?.status === "error" }, undefined)];
}

function resultSummary(event: Fields): string {
  const stats = asFields(event.stats);
  const duration = typeof stats.duration_ms === "number" ? [durationLabel(stats.duration_ms)] : [];
  const isFailed = event.status === "error";
  const detail = isFailed ? [String(asFields(event.error).message)] : [...tokensLabel(stats), ...toolCallsLabel(stats)];

  return resultLine(isFailed ? "failed" : "finished", [...duration, ...detail]);
}

function tokensLabel(stats: Fields): string[] {
  return typeof stats.total_tokens === "number" ? [`${stats.total_tokens.toLocaleString("en-US")} tokens`] : [];
}

function toolCallsLabel(stats: Fields): string[] {
  if (typeof stats.tool_calls !== "number") return [];

  return [`${String(stats.tool_calls)} ${stats.tool_calls === 1 ? "tool call" : "tool calls"}`];
}

function answerText(answer: Fields | undefined): string | undefined {
  if (!answer) return undefined;

  return answer.status === "error" ? String(asFields(answer.error).message) : String(answer.output);
}

function isUnmatchedFailure(result: Fields, answers: GeminiAnswers): boolean {
  return result.status === "error" && !answers.callIds.has(String(result.tool_id));
}

function isSilentSuccess(answer: Fields | undefined): boolean {
  return answer?.status !== "error" && answer !== undefined && String(answer.output ?? "") === "";
}
