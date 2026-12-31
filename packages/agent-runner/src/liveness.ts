// The claim loop otherwise logs only on error, stop, or a fatal crash: 11+ hours of silence in production reads the same as wedged. This says the loop is alive, at most once a minute.

export type ClaimTickOutcome =
  | { kind: "empty" }
  | { kind: "dispatched"; visitId: string }
  | { kind: "aborted"; visitId: string }
  /** The agent definition's latest version is what the recipe holder holds now, and the floor was told; `latest` null when the floor no longer has it. */
  | { kind: "pushed"; definitionId: string; latest: string | null }
  /** The visit had already reported, or was never there: nothing to run, and the dispatch is acked rather than tried again until it dies. */
  | { kind: "settled"; visitId: string; why: "reported" | "absent" }
  /** No retry can start the visit, so its dispatch was dead-lettered with the reason. */
  | { kind: "refused"; visitId: string; reason: string }
  | { kind: "error"; message: string };

export const LIVENESS_LOG_INTERVAL_MS = 60_000;

/** `lastLoggedAt` is null before the first log; a minute is measured against `now`, both in epoch ms so a test never needs the wall clock. */
export function dueForLivenessLog(lastLoggedAt: number | null, now: number, intervalMs: number = LIVENESS_LOG_INTERVAL_MS): boolean {
  return lastLoggedAt === null || now - lastLoggedAt >= intervalMs;
}

/** What a tick claimed, in one greppable phrase: idle, or how many of each outcome kind. */
export function describeClaimTick(outcomes: ClaimTickOutcome[]): string {
  if (outcomes.length === 0) return "idle, claimed nothing";

  return `claimed ${outcomes.length} (${outcomes.map((outcome) => outcome.kind).join(", ")})`;
}
