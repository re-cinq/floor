// What every agent's transcript reading shares: the entry kinds, JSON parsing, clipping, dropping the agent's folder, the tool row and the unknown event row.
export type TranscriptEntry =
  | { kind: "said" | "user" | "error" | "result" | "raw" | "thinking"; text: string }
  | { kind: "system" | "event"; text: string; json: string }
  | { kind: "tool"; summary: string; input?: string; preview?: string; result?: string; isError?: true };

export type Fields = Record<string, unknown>;

export interface ToolRow {
  summary: string;
  input?: string;
  /** Undefined while the tool has not answered yet. */
  result: string | undefined;
  isError: boolean;
}

const PREVIEW_MAX = 120;
const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const SUMMARY_MAX = 100;
const SUMMARY_KEYS = ["command", "file_path", "pattern", "path", "description", "url"];

export function parsedEvent(text: string): Fields | undefined {
  try {
    const parsed: unknown = JSON.parse(text);

    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Fields) : undefined;
  } catch {
    return undefined;
  }
}

export function asFields(value: unknown): Fields {
  return typeof value === "object" && value !== null ? (value as Fields) : {};
}

export function clipped(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export function withoutFolder(text: string, cwd: string | undefined): string {
  return cwd ? text.split(`${cwd}/`).join("") : text;
}

export function toolEntryWithResult({ summary, input, result, isError }: ToolRow, cwd: string | undefined): TranscriptEntry {
  if (result === undefined) return { kind: "tool", summary, input };

  const preview = clipped(withoutFolder(result, cwd).replace(/\n[\s\S]*/, "…"), PREVIEW_MAX);
  const errorFlag = isError ? { isError: true as const } : {};

  return preview === result ? { kind: "tool", summary, input, result, ...errorFlag } : { kind: "tool", summary, input, preview, result, ...errorFlag };
}

/** The tool's name and the one argument that says what it touched. */
export function toolSummary(name: string, input: Fields, cwd: string | undefined): string {
  const key = SUMMARY_KEYS.find((candidate) => typeof input[candidate] === "string");
  if (!key) return `→ ${name}`;

  return `→ ${name}: ${clipped(withoutFolder(String(input[key]), cwd), SUMMARY_MAX)}`;
}

export function unknownEventEntry(event: Fields): TranscriptEntry {
  return { kind: "event", text: String(event.type), json: JSON.stringify(event, null, 2) };
}

export function durationLabel(milliseconds: number): string {
  const seconds = milliseconds / MS_PER_SECOND;

  return seconds < SECONDS_PER_MINUTE ? `${seconds.toFixed(1)} s` : `${String(Math.floor(seconds / SECONDS_PER_MINUTE))}m ${String(Math.round(seconds % SECONDS_PER_MINUTE))}s`;
}

/** What the call was given, in full: a written file's content, an edit's old and new text, a command, or the arguments as JSON. */
export function toolInput(name: string, input: Fields, cwd: string | undefined): string {
  const path = withoutFolder(String(input.file_path), cwd);
  if (name === "Write") return `${path}\n\n${String(input.content)}`;
  if (name === "Edit") return `${path}\n\n- ${String(input.old_string)}\n+ ${String(input.new_string)}`;
  if (name === "Bash") return withoutFolder(String(input.command), cwd);

  return withoutFolder(JSON.stringify(input, null, 2), cwd);
}

export type Verdict = "finished" | "failed";

/** The run's last line: the verdict, then what is known of the run, joined by " · ". */
export function resultLine(verdict: Verdict, parts: readonly string[]): string {
  const label = verdict === "failed" ? "✗ failed" : "✓ finished";

  return parts.length === 0 ? label : `${label} — ${parts.join(" · ")}`;
}

export function resultText(content: unknown): string {
  return Array.isArray(content) ? content.map((part) => String(asFields(part).text ?? "")).join("\n") : String(content);
}
