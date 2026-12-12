// What the backend remembers of each run: its transcript, how it ended, and its process while it runs.
import type { LineEdge } from "@re-cinq/floor-contracts";
import type { RunLine } from "../protocol.js";

export interface RunEnding {
  exitCode: number | null;
  /** Why the floor failed the run. */
  error?: string;
  /** The outcome the floor would take from the visit. */
  outcome?: string;
  /** The values the agent stated for the station's declared value produces. */
  producedValues?: Record<string, string>;
  /** Each declared file produce and whether the run left it. */
  produced?: { name: string; found: boolean }[];
  /** The line edge the floor would follow from this outcome. */
  edge?: LineEdge;
  /** What the run cost in US dollars. */
  costUsd?: number;
  /** How long the run took in milliseconds. */
  durationMs?: number;
}

/** The part of a record kept on disk for each run. */
export interface RunTranscript {
  lines: RunLine[];
  ended?: RunEnding;
  model: string;
  effort?: string;
}

/** The running agent process, as far as a record needs it. */
interface Cancellable {
  cancel(): void;
}

export interface RunRecord extends RunTranscript {
  process?: Cancellable;
}

export function appendLine(record: RunRecord, line: RunLine): void {
  record.lines.push(line);
}

export function endRecord(record: RunRecord, ending: RunEnding): void {
  record.ended = ending;
  record.process = undefined;
}

export function readRecord({ lines, ended }: RunRecord, after: number): Pick<RunTranscript, "lines" | "ended"> {
  return { lines: lines.slice(after), ...(ended && { ended }) };
}
