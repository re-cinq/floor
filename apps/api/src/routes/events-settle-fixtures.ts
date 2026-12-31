// The three ways a caller settles an event through the HTTP routes, and the row fields each leaves behind.
import { expect } from "vitest";

export interface SettleCase {
  action: string;
  url: "ack" | "fail";
  payload: { error: string; permanent: boolean } | undefined;
  expected: Record<string, unknown>;
}

export const SETTLE_CASES: SettleCase[] = [
  { action: "acks", url: "ack", payload: undefined, expected: { ackedAt: expect.any(Date), deadAt: null, lastError: null } },
  {
    action: "fails",
    url: "fail",
    payload: { error: "late", permanent: false },
    expected: { ackedAt: null, claimedAt: null, attempts: 1, lastError: "late", deadAt: null },
  },
  {
    action: "dead-letters",
    url: "fail",
    payload: { error: "late", permanent: true },
    expected: { ackedAt: null, claimedAt: null, attempts: 1, lastError: "late", deadAt: expect.any(Date) },
  },
];
