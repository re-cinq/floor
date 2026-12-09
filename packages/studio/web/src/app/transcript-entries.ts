// A run's output, read for a person: what the agent said, each tool it called, what was refused, and the sum of the run. Claude's stream-json events are read; any other line is kept as it is.
import type { RunOutput } from "./use-run";

export type TranscriptEntry =
  | { kind: "said" | "user" | "error" | "result" | "raw" | "thinking"; text: string }
  | { kind: "system" | "event"; text: string; json: string }
  | { kind: "tool"; summary: string; input?: string; preview?: string; result?: string; isError?: true };

type Fields = Record<string, unknown>;

/** The tool answers by the id of the call they answer, which may arrive in a later event. */
interface ToolAnswers {
  results: Map<string, string>;
  callIds: Set<string>;
  errorIds: Set<string>;
  /** The agent's folder, from the init event; its prefix is dropped from tool summaries. */
  cwd: string | undefined;
}

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const COST_DIGITS = 4;
const SUMMARY_MAX = 100;
const PREVIEW_MAX = 120;
const SUMMARY_KEYS = ["command", "file_path", "pattern", "path", "description", "url"];

export function transcriptEntries(lines: readonly RunOutput[]): TranscriptEntry[] {
  const answers = toolAnswersOf(lines);

  return lines.flatMap((line) => entriesOfLine(line, answers));
}

function toolAnswersOf(lines: readonly RunOutput[]): ToolAnswers {
  const blocks = lines.flatMap((line) => blocksOf(line.text));
  const results = new Map(blocks.filter((block) => block.type === "tool_result" && typeof block.tool_use_id === "string").map((block) => [String(block.tool_use_id), resultText(block.content)]));
  const callIds = new Set(blocks.filter((block) => block.type === "tool_use" && typeof block.id === "string").map((block) => String(block.id)));

  const errorIds = new Set(blocks.filter((block) => block.type === "tool_result" && block.is_error === true).map((block) => String(block.tool_use_id)));

  return { results, callIds, errorIds, cwd: agentFolderOf(lines) };
}

function agentFolderOf(lines: readonly RunOutput[]): string | undefined {
  const initEvent = lines.map((line) => parsedEvent(line.text)).find((event) => event?.type === "system" && event.subtype === "init");

  return typeof initEvent?.cwd === "string" ? initEvent.cwd : undefined;
}

function blocksOf(text: string): Fields[] {
  const event = parsedEvent(text);

  return event?.type === "assistant" || event?.type === "user" ? contentOf(event) : [];
}

function entriesOfLine(line: RunOutput, answers: ToolAnswers): TranscriptEntry[] {
  if (line.stream === "stderr") return [{ kind: "error", text: line.text }];
  const event = parsedEvent(line.text);

  return event ? entriesOfEvent(event, answers) : [{ kind: "raw", text: line.text }];
}

function entriesOfEvent(event: Fields, answers: ToolAnswers): TranscriptEntry[] {
  if (event.type === "result") return [{ kind: "result", text: resultSummary(event) }];
  if (event.type === "assistant" || event.type === "user") return contentOf(event).flatMap((block) => entryOfBlock(block, answers, event.type === "user" ? "user" : "said"));
  if (event.type === "system") return [{ kind: "system", text: systemLabel(event), json: JSON.stringify(event, null, 2) }];

  return [{ kind: "event", text: String(event.type), json: JSON.stringify(event, null, 2) }];
}

function systemLabel(event: Fields): string {
  if (event.subtype !== "init") return String(event.subtype);
  const model = typeof event.model === "string" ? [event.model] : [];
  const tools = Array.isArray(event.tools) ? [`${String(event.tools.length)} tools`] : [];

  return ["session", ...model, ...tools].join(" · ");
}

function entryOfBlock(block: Fields, answers: ToolAnswers, textKind: "said" | "user"): TranscriptEntry[] {
  if (block.type === "text") return [{ kind: textKind, text: String(block.text) }];
  if (block.type === "thinking") return String(block.thinking).trim() === "" ? [] : [{ kind: "thinking", text: String(block.thinking) }];
  if (block.type === "tool_use") return [toolEntry(block, answers)];

  return isUnmatchedRefusal(block, answers) ? [{ kind: "error", text: resultText(block.content) }] : [];
}

function isUnmatchedRefusal(block: Fields, answers: ToolAnswers): boolean {
  return block.type === "tool_result" && block.is_error === true && !answers.callIds.has(String(block.tool_use_id));
}

function toolEntry(call: Fields, answers: ToolAnswers): TranscriptEntry {
  const summary = toolSummary(String(call.name), asFields(call.input), answers.cwd);
  const input = toolInput(String(call.name), asFields(call.input), answers.cwd);
  const result = answers.results.get(String(call.id));
  if (result === undefined) return { kind: "tool", summary, input };

  const preview = clipped(withoutFolder(result, answers.cwd).replace(/\n[\s\S]*/, "…"), PREVIEW_MAX);

  const errorFlag = answers.errorIds.has(String(call.id)) ? { isError: true as const } : {};

  return preview === result ? { kind: "tool", summary, input, result, ...errorFlag } : { kind: "tool", summary, input, preview, result, ...errorFlag };
}

/** What the call was given, in full: a written file's content, an edit's old and new text, a command, or the arguments as JSON. */
function toolInput(name: string, input: Fields, cwd: string | undefined): string {
  const path = withoutFolder(String(input.file_path), cwd);
  if (name === "Write") return `${path}\n\n${String(input.content)}`;
  if (name === "Edit") return `${path}\n\n- ${String(input.old_string)}\n+ ${String(input.new_string)}`;
  if (name === "Bash") return withoutFolder(String(input.command), cwd);

  return withoutFolder(JSON.stringify(input, null, 2), cwd);
}

function clipped(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** The tool's name and the one argument that says what it touched. */
function toolSummary(name: string, input: Fields, cwd: string | undefined): string {
  const key = SUMMARY_KEYS.find((candidate) => typeof input[candidate] === "string");
  if (!key) return `→ ${name}`;

  return `→ ${name}: ${clipped(withoutFolder(String(input[key]), cwd), SUMMARY_MAX)}`;
}

function withoutFolder(text: string, cwd: string | undefined): string {
  return cwd ? text.split(`${cwd}/`).join("") : text;
}

function resultSummary(event: Fields): string {
  const turns = Number(event.num_turns);
  const turnLabel = turns === 1 ? "turn" : "turns";
  const cost = Number(event.total_cost_usd).toFixed(COST_DIGITS);

  return `${resultVerdict(event)} — ${durationLabel(Number(event.duration_ms))} · $${cost} · ${String(turns)} ${turnLabel}`;
}

function resultVerdict(event: Fields): string {
  const isFailed = event.is_error === true || String(event.subtype ?? "").startsWith("error");

  return isFailed ? "✗ failed" : "✓ finished";
}

function durationLabel(milliseconds: number): string {
  const seconds = milliseconds / MS_PER_SECOND;

  return seconds < SECONDS_PER_MINUTE ? `${seconds.toFixed(1)} s` : `${String(Math.floor(seconds / SECONDS_PER_MINUTE))}m ${String(Math.round(seconds % SECONDS_PER_MINUTE))}s`;
}

function resultText(content: unknown): string {
  return Array.isArray(content) ? content.map((part) => String(asFields(part).text ?? "")).join("\n") : String(content);
}

function contentOf(event: Fields): Fields[] {
  const content = asFields(event.message).content;

  return Array.isArray(content) ? content.map(asFields) : [];
}

function parsedEvent(text: string): Fields | undefined {
  try {
    const parsed: unknown = JSON.parse(text);

    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Fields) : undefined;
  } catch {
    return undefined;
  }
}

function asFields(value: unknown): Fields {
  return typeof value === "object" && value !== null ? (value as Fields) : {};
}
