// An events table row and its mapping to the FloorEvent the queue hands out.

import type { FloorEvent } from "./events.js";

// snake_case here mirrors Postgres's own column names verbatim, a third-party shape (the plugin's own naming-convention exemption case) rather than ours to rename.
/* eslint-disable @typescript-eslint/naming-convention */
interface EventRow {
  id: number | string;
  name: string;
  payload: unknown;
  dedupe_key: string | null;
  tags: string[] | null;
  run_id: string | null;
  not_before: Date;
  created_at: Date;
  claimed_at: Date | null;
  claimed_by: string | null;
  acked_at: Date | null;
  attempts: number;
  last_error: string | null;
  dead_at: Date | null;
  dropped_at: Date | null;
}
/* eslint-enable @typescript-eslint/naming-convention */

export function toEvent(row: EventRow): FloorEvent {
  return {
    id: String(row.id),
    name: row.name,
    payload: row.payload,
    dedupeKey: row.dedupe_key,
    tags: row.tags ?? [],
    runId: row.run_id,
    availableAt: row.not_before,
    createdAt: row.created_at,
    claimedAt: row.claimed_at,
    claimedBy: row.claimed_by,
    ackedAt: row.acked_at,
    attempts: row.attempts,
    lastError: row.last_error,
    deadAt: row.dead_at,
    droppedAt: row.dropped_at,
  };
}
