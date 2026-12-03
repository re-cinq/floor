// How the floor retries an event: the wait before each attempt and the attempt that dead-letters it.
const MS_PER_MINUTE = 60_000;
const BASE_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MINUTES = 10;
const MAX_BACKOFF_MS = MAX_BACKOFF_MINUTES * MS_PER_MINUTE;

export const MAX_EVENT_ATTEMPTS = 8;

/** min(base * 2^attempts, max). */
export function backoffMs(attempts: number, base = BASE_BACKOFF_MS, max = MAX_BACKOFF_MS): number {
  return Math.min(base * 2 ** Math.max(0, attempts), max);
}
