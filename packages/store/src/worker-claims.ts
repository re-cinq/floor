// The last claim each tag saw, so the floor can tell which workers are connected now.

import type { WorkerClaimFields } from "@re-cinq/floor-contracts";
import type { PgPool } from "./pg.js";

export type WorkerClaim = WorkerClaimFields<Date>;

export interface WorkerClaims {
  /** Stamps every named tag with the claimer and the store clock, replacing the tag's earlier claim. */
  record(claim: { tags: string[]; claimedBy: string }): Promise<void>;
  /** Every claimed tag, sorted by tag in code-point order. */
  list(): Promise<WorkerClaim[]>;
}

export interface PgWorkerClaimsDeps {
  pool: PgPool;
  now: () => Date;
}

export class PgWorkerClaims implements WorkerClaims {
  constructor(private readonly deps: PgWorkerClaimsDeps) {}

  async record({ tags, claimedBy }: { tags: string[]; claimedBy: string }): Promise<void> {
    if (tags.length === 0) return;

    await this.deps.pool.query(
      `insert into worker_claims (tag, claimed_by, last_claim_at)
       select tag, $2, $3 from unnest($1::text[]) as tag
       on conflict (tag) do update set claimed_by = excluded.claimed_by, last_claim_at = excluded.last_claim_at`,
      [[...new Set(tags)], claimedBy, this.deps.now().toISOString()],
    );
  }

  async list(): Promise<WorkerClaim[]> {
    const { rows } = await this.deps.pool.query(`select tag, claimed_by, last_claim_at from worker_claims order by tag collate "C"`);

    return rows.map((row) => ({ tag: row.tag, claimedBy: row.claimed_by, lastClaimAt: row.last_claim_at }));
  }
}
