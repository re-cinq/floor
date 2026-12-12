// Reads how an agent's transcript ended, whichever CLI printed it, with the parser the floor reads its pods' output by.
import { readSinkEvent, spokenIn } from "@floor/api/sink-event";
import type { RunLine } from "../protocol.js";

/** Spelled out here, since the published types cannot name the private `@floor/api`. */
export interface RunEnd {
  /** The agent's last words, left out when it said none. */
  answer?: string;
  failed: boolean;
  costUsd?: number;
  turns?: number;
  durationMs?: number;
  usage?: unknown;
}

/** The end of a transcript, or nothing when the agent never came to one. `usage` counts what was read from the cache apart from `input_tokens`. */
export function runEndOf(lines: RunLine[]): RunEnd | undefined {
  const printed = lines.filter(({ stream }) => stream === "stdout").map(({ text }) => parseJsonLine(text));
  const end = printed
    .map(readSinkEvent)
    .filter((event) => event.kind === "result")
    .at(-1);

  return end && { ...end.cost, answer: end.text || spokenIn(printed) || undefined, failed: end.failed };
}

function parseJsonLine(text: string): unknown {
  if (!text.startsWith("{")) return undefined;

  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
