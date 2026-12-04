import { MAX_EVENT_ATTEMPTS, backoffMs } from "@re-cinq/floor-assembly-lines";

export type NextAttempt = { kind: "dead" } | { kind: "retry"; availableAt: Date };

export function nextAttempt(attempts: number, now: Date): NextAttempt {
  if (attempts + 1 >= MAX_EVENT_ATTEMPTS) return { kind: "dead" };

  return { kind: "retry", availableAt: new Date(now.getTime() + backoffMs(attempts)) };
}
