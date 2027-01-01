// The agent station's contract with its own output, ported from lore's node-outcome.ts: `LORE_NODE_RESULT:` first, then `REVIEW_RESULT:`, then success; a marker present but unusable fails. Outcomes are the station's own, not a closed set.

/** What the agent said its outcome with: a `LORE_NODE_RESULT:` line, a `REVIEW_RESULT:` verdict and no marker, or neither, so the outcome was read into its silence. */
export type Spoke = "marker" | "review" | "nothing";

export interface AgentVerdict {
  outcome: string;
  spoke: Spoke;
  /** What the agent said it produced, by name; the caller keeps only what the station declares. */
  produced: Record<string, string>;
  /** What the agent said it produced that was not text, by name; set only when there is any. */
  nonText?: Record<string, unknown>;
  error?: string;
}

// Agents copy the marker out of a prompt that shows it as inline code, backticks included.
const MARKER = /^`*LORE_NODE_RESULT:[ \t]*(.*?)`*[ \t]*$/gm;
const REVIEW_VERDICT = /REVIEW_RESULT:\s*(APPROVED|CHANGES_REQUESTED)/gi;
const MAX_ERROR_CHARS = 300;
export const UNSPOKEN_RESULT = "the agent ended without a LORE_NODE_RESULT or REVIEW_RESULT line, and its station requires one";

/** What an agent may report: its station's outcomes, and `failed`, which every station accepts. */
export function agentOutcomes(outcomes: readonly string[]): string[] {
  return outcomes.includes("failed") ? [...outcomes] : [...outcomes, "failed"];
}

export function readAgentVerdict(output: string | undefined, outcomes: readonly string[]): AgentVerdict {
  const payload = lastMarkerPayload(output ?? "");

  if (payload === null) return reviewVerdict(output ?? "", outcomes);

  return verdictFromPayload(payload, agentOutcomes(outcomes)) ?? malformed(payload);
}

export function requiredVerdict(verdict: AgentVerdict, station: { resultRequired?: boolean }): AgentVerdict {
  if (!station.resultRequired || verdict.spoke !== "nothing") return verdict;

  return { ...verdict, outcome: "failed", error: UNSPOKEN_RESULT };
}

// Line-start and last-wins together make the marker safe to discuss: quoting it mid-sentence decides nothing, and printing it after explaining it is read by its final word.
function lastMarkerPayload(output: string): string | null {
  const last = [...output.matchAll(MARKER)].at(-1);

  return last ? last[1].trim() : null;
}

// The last verdict decides, as the last marker does.
function reviewVerdict(output: string, outcomes: readonly string[]): AgentVerdict {
  const said = [...output.matchAll(REVIEW_VERDICT)].at(-1)?.[1];

  if (!said) return { outcome: "success", produced: {}, spoke: "nothing" };
  const outcome = said.toUpperCase() === "APPROVED" ? "success" : "changes_requested";

  return outcomes.includes(outcome) ? { outcome, produced: {}, spoke: "review" } : unlisted(said, outcome, outcomes);
}

function unlisted(said: string, outcome: string, outcomes: readonly string[]): AgentVerdict {
  const error = `REVIEW_RESULT: ${said} reports ${outcome}, and the station has the outcomes ${outcomes.join(", ")}`.slice(0, MAX_ERROR_CHARS);

  return { outcome: "failed", produced: {}, error, spoke: "review" };
}

function verdictFromPayload(payload: string, allowed: readonly string[]): AgentVerdict | null {
  if (allowed.includes(payload)) return { outcome: payload, produced: {}, spoke: "marker" };
  const parsed = parseObject(payload);

  if (typeof parsed?.outcome !== "string" || !allowed.includes(parsed.outcome)) return null;

  return spokenVerdict(parsed.outcome, parsed.produced ?? parsed.extras);
}

function spokenVerdict(outcome: string, said: unknown): AgentVerdict {
  const verdict: AgentVerdict = { outcome, produced: stringsOf(said), spoke: "marker" };
  const nonText = nonTextOf(said);

  return Object.keys(nonText).length > 0 ? { ...verdict, nonText } : verdict;
}

function parseObject(payload: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(payload);

    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function stringsOf(candidate: unknown): Record<string, string> {
  if (typeof candidate !== "object" || candidate === null) return {};
  const strings = Object.entries(candidate).filter((entry): entry is [string, string] => typeof entry[1] === "string");

  return Object.fromEntries(strings);
}

function nonTextOf(candidate: unknown): Record<string, unknown> {
  if (typeof candidate !== "object" || candidate === null) return {};

  return Object.fromEntries(Object.entries(candidate).filter(([, value]) => typeof value !== "string"));
}

// Spoken but misheard: falling through to success would turn an agent's objection into a pass.
function malformed(payload: string): AgentVerdict {
  const error = `unparseable LORE_NODE_RESULT line: LORE_NODE_RESULT: ${payload}`.slice(0, MAX_ERROR_CHARS);

  return { outcome: "failed", produced: {}, error, spoke: "marker" };
}
