// Worker claims held in plain memory, outside the snapshot: who is connected now is not worth restoring after a restart.

import { compareText } from "./memory-collation.js";
import type { WorkerClaim, WorkerClaims } from "./worker-claims.js";

/** One shared Map, so every store handed out sees the same claims. It sits outside `MemoryState` and the snapshot on purpose: it says who is connected now, and a restart forgets it. */
export function createMemoryWorkerClaims(defaultNow: () => Date): (now?: () => Date) => WorkerClaims {
  const claims = new Map<string, WorkerClaim>();

  return (now = defaultNow) => new MemoryWorkerClaims(claims, now);
}

export class MemoryWorkerClaims implements WorkerClaims {
  constructor(
    private readonly claims: Map<string, WorkerClaim>,
    private readonly now: () => Date,
  ) {}

  async record({ tags, claimedBy }: { tags: string[]; claimedBy: string }): Promise<void> {
    tags.forEach((tag) => this.claims.set(tag, { tag, claimedBy, lastClaimAt: this.now() }));
  }

  async list(): Promise<WorkerClaim[]> {
    return [...this.claims.values()].sort((left, right) => compareText(left.tag, right.tag)).map((claim) => ({ ...claim, lastClaimAt: new Date(claim.lastClaimAt) }));
  }
}
