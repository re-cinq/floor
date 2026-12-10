// Claude's stream-json events, read for a person: what it said, each tool it called with the tool's answer, what was refused, and the sum of the run.
import type { RunOutput } from "./use-run";
import { asFields, durationLabel, parsedEvent, resultLine, resultText, toolEntryWithResult, toolInput, toolSummary, unknownEventEntry, type Fields, type TranscriptEntry, type Verdict } from "./transcript-shared";

/** The tool answers by the id of the call they answer, which may arrive in a later event. */
export interface ClaudeAnswers {
  results: Map<string, string>;
  callIds: Set<string>;
  errorIds: Set<string>;
  /** The agent's folder, from the init event; its prefix is dropped from tool summaries. */
  cwd: string | undefined;
}

const COST_DIGITS = 4;

export function claudeAnswersOf(lines: readonly RunOutput[]): ClaudeAnswers {
  const blocks = lines.flatMap((line) => blocksOf(line.text));
  const results = new Map(blocks.filter((block) => block.type === "tool_result" && typeof block.tool_use_id === "string").map((block) => [String(block.tool_use_id), resultText(block.content)]));
  const callIds = new Set(blocks.filter((block) => block.type === "tool_use" && typeof block.id === "string").map((block) => String(block.id)));

  const errorIds = new Set(blocks.filter((block) => block.type === "tool_result" && block.is_error === true).map((block) => String(block.tool_use_id)));

  return { results, callIds, errorIds, cwd: agentFolderOf(lines) };
}

export function claudeEntries(event: Fields, answers: ClaudeAnswers): TranscriptEntry[] {
  if (event.type === "result") return [{ kind: "result", text: resultSummary(event) }];
  if (event.type === "assistant" || event.type === "user") return contentOf(event).flatMap((block) => entryOfBlock(block, answers, event.type === "user" ? "user" : "said"));
  if (event.type === "system") return [{ kind: "system", text: systemLabel(event), json: JSON.stringify(event, null, 2) }];

  return [unknownEventEntry(event)];
}

function agentFolderOf(lines: readonly RunOutput[]): string | undefined {
  const initEvent = lines.map((line) => parsedEvent(line.text)).find((event) => event?.type === "system" && event.subtype === "init");

  return typeof initEvent?.cwd === "string" ? initEvent.cwd : undefined;
}

function blocksOf(text: string): Fields[] {
  const event = parsedEvent(text);

  return event?.type === "assistant" || event?.type === "user" ? contentOf(event) : [];
}

function systemLabel(event: Fields): string {
  if (event.subtype !== "init") return String(event.subtype);
  const model = typeof event.model === "string" ? [event.model] : [];
  const tools = Array.isArray(event.tools) ? [`${String(event.tools.length)} tools`] : [];

  return ["session", ...model, ...tools].join(" · ");
}

function entryOfBlock(block: Fields, answers: ClaudeAnswers, textKind: "said" | "user"): TranscriptEntry[] {
  if (block.type === "text") return [{ kind: textKind, text: String(block.text) }];
  if (block.type === "thinking") return String(block.thinking).trim() === "" ? [] : [{ kind: "thinking", text: String(block.thinking) }];
  if (block.type === "tool_use") return [toolEntry(block, answers)];

  return isUnmatchedRefusal(block, answers) ? [{ kind: "error", text: resultText(block.content) }] : [];
}

function isUnmatchedRefusal(block: Fields, answers: ClaudeAnswers): boolean {
  return block.type === "tool_result" && block.is_error === true && !answers.callIds.has(String(block.tool_use_id));
}

function toolEntry(call: Fields, answers: ClaudeAnswers): TranscriptEntry {
  const summary = toolSummary(String(call.name), asFields(call.input), answers.cwd);
  const input = toolInput(String(call.name), asFields(call.input), answers.cwd);

  return toolEntryWithResult({ summary, input, result: answers.results.get(String(call.id)), isError: answers.errorIds.has(String(call.id)) }, answers.cwd);
}

function resultSummary(event: Fields): string {
  const duration = typeof event.duration_ms === "number" ? [durationLabel(event.duration_ms)] : [];
  const cost = typeof event.total_cost_usd === "number" ? [`$${event.total_cost_usd.toFixed(COST_DIGITS)}`] : [];

  return resultLine(resultVerdict(event), [...duration, ...cost, ...turnsLabel(event)]);
}

function turnsLabel(event: Fields): string[] {
  if (typeof event.num_turns !== "number") return [];

  return [`${String(event.num_turns)} ${event.num_turns === 1 ? "turn" : "turns"}`];
}

function resultVerdict(event: Fields): Verdict {
  const isFailed = event.is_error === true || String(event.subtype ?? "").startsWith("error");

  return isFailed ? "failed" : "finished";
}

function contentOf(event: Fields): Fields[] {
  const content = asFields(event.message).content;

  return Array.isArray(content) ? content.map(asFields) : [];
}
