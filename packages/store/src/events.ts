// The queue every worker pulls from: the floor's own loop claims every name except station_run.dispatch/abort, a cluster agent claims only those, by tag.

import type { Pool, PoolClient } from "pg";
import { abortTags } from "./abort-tags.js";
import { addCondition } from "./rows.js";
import { nextAttempt } from "./event-retry.js";
import { reapSettledRunEvents } from "./events-retention.js";
import { toEvent } from "./event-row.js";
import type { Visit } from "./types.js";

export interface EnqueueInput {
  name: string;
  payload: unknown;
  /** A repeated enqueue with the same key returns the existing row rather than inserting a second one. */
  dedupeKey?: string;
  /** `station_run.dispatch`/`station_run.abort` only: a claimer must offer every one of these. */
  tags?: string[];
  runId?: string;
  availableAt?: Date;
}

export interface FloorEvent {
  id: string;
  name: string;
  payload: unknown;
  dedupeKey: string | null;
  tags: string[];
  runId: string | null;
  availableAt: Date;
  createdAt: Date;
  claimedAt: Date | null;
  claimedBy: string | null;
  ackedAt: Date | null;
  attempts: number;
  lastError: string | null;
  deadAt: Date | null;
  droppedAt: Date | null;
}

const MS_PER_MINUTE = 60_000;
const CLAIM_STALE_MINUTES = 5;
export const CLAIM_STALE_MS = CLAIM_STALE_MINUTES * MS_PER_MINUTE;
const UNCLAIMED_DISPATCH_MINUTES = 30;
export const UNCLAIMED_DISPATCH_MS = UNCLAIMED_DISPATCH_MINUTES * MS_PER_MINUTE;

/** The events of a run that a stop leaves queued; a node may name its start anything, so what stays is listed and the rest is dropped. */
export const KEPT_ON_STOP = { names: ["station_run.reported", "station_run.abort"], prefix: "internal." };

/** SQL for "not yet acked, dead or dropped", the predicate of the `events_claimable` index. */
export const UNSETTLED = "acked_at is null and dead_at is null and dropped_at is null";

/** SQL for "the worker in this parameter, such as $3, holds the claim". */
function heldBy(workerParam: string): string {
  return `claimed_by = ${workerParam} and claimed_at is not null and ${UNSETTLED}`;
}

/** SQL for an unsettled event the caller may change: a null in the parameter names no worker and lets any claim through. */
function mayBeChangedBy(workerParam: string): string {
  return `${UNSETTLED} and (${workerParam}::text is null or (${heldBy(workerParam)}))`;
}

export interface EventStoreDeps {
  connection: Pool | PoolClient;
  now?: () => Date;
}

/** The queue every worker pulls from, whatever holds it. */
export interface EventQueue {
  reapSettledRunEvents(settledBefore: Date): Promise<number>;
  enqueue(input: EnqueueInput): Promise<FloorEvent>;
  claim(input: { names: string[]; tags?: string[]; limit: number; claimedBy: string }): Promise<FloorEvent[]>;
  claimExcept(input: { excludedNames: string[]; limit: number; claimedBy: string }): Promise<FloorEvent[]>;
  /** Restarts the CLAIM_STALE_MS a claim has left, from now; claimedAt keeps the instant of the claim. True when that worker holds the claim and it was renewed; false when it does not, with nothing changed. */
  renew(id: string, claimedBy: string): Promise<boolean>;
  /** For ack, fail and deadLetter: only an event not yet acked, dead or dropped changes. Naming a worker changes it only while that worker holds the claim; naming none changes it whoever holds it. */
  ack(id: string, claimedBy?: string): Promise<void>;
  fail(id: string, error: string, claimedBy?: string): Promise<void>;
  deadLetter(id: string, error: string, claimedBy?: string): Promise<void>;
  dropQueued(runId: string): Promise<void>;
  unclaimedDispatches(now: Date): Promise<FloorEvent[]>;
  dropByName(name: string): Promise<void>;
  pendingByName(name: string): Promise<FloorEvent | null>;
  unsettledByName(name: string): Promise<FloorEvent[]>;
  claimedDispatchTags(visit: Pick<Visit, "id" | "runId">): Promise<string[] | null>;
  deferPendingAgentDispatches(heldUntil: Date): Promise<void>;
  claimableCount(): Promise<number>;
  deadCount(): Promise<number>;
  get(id: string): Promise<FloorEvent | null>;
  listByRun(runId: string): Promise<FloorEvent[]>;
  feed(filter: EventsFeedFilter): Promise<EventsFeedPage>;
  /** Writes the visit's id onto the event's payload under `answeredVisitIds`, a list kept in the order the visits were answered. */
  noteAnswered(id: string, visitId: string): Promise<void>;
}

export class EventStore implements EventQueue {
  constructor(private readonly deps: EventStoreDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  async reapSettledRunEvents(settledBefore: Date): Promise<number> {
    return reapSettledRunEvents(this.deps.connection, settledBefore);
  }

  /** Idempotent on `dedupeKey`: a redelivered enqueue returns the existing row rather than inserting a second one. */
  async enqueue(input: EnqueueInput): Promise<FloorEvent> {
    const now = this.now();
    const { rows } = await this.deps.connection.query(
      `insert into events (name, payload, dedupe_key, tags, run_id, not_before, created_at)
       values ($1, $2::jsonb, $3, coalesce($4::text[], '{}'), $5, $6::timestamptz, $7::timestamptz)
       on conflict (dedupe_key) do update set dedupe_key = events.dedupe_key
       returning *`,
      [
        input.name,
        JSON.stringify(input.payload),
        input.dedupeKey ?? null,
        input.tags ?? null,
        input.runId ?? null,
        input.availableAt ?? now,
        now,
      ],
    );

    return toEvent(rows[0]);
  }

  /** A batch of due, unclaimed (or staled-out) events, filtered to the given names and, when `tags` is given, to events whose own tags are all offered by the caller. */
  async claim(input: { names: string[]; tags?: string[]; limit: number; claimedBy: string }): Promise<FloorEvent[]> {
    return this.claimWhere({
      nameFilter: "name = any($1::text[])",
      nameFilterValue: input.names,
      tags: input.tags,
      limit: input.limit,
      claimedBy: input.claimedBy,
    });
  }

  /** Like `claim`, but takes every due, unclaimed (or staled-out) event whose name is not one of the excluded ones. No tag filter. */
  async claimExcept(input: { excludedNames: string[]; limit: number; claimedBy: string }): Promise<FloorEvent[]> {
    return this.claimWhere({
      nameFilter: "name <> all($1::text[])",
      nameFilterValue: input.excludedNames,
      limit: input.limit,
      claimedBy: input.claimedBy,
    });
  }

  private async claimWhere(input: {
    nameFilter: string;
    nameFilterValue: string[];
    tags?: string[];
    limit: number;
    claimedBy: string;
  }): Promise<FloorEvent[]> {
    const now = this.now();
    const staleBefore = new Date(now.getTime() - CLAIM_STALE_MS);

    // greatest() ignores a null renewed_at, and outranks a renewal older than the claim, which an API without renewals leaves behind.
    const { rows } = await this.deps.connection.query(
      `with candidate as (
         select id from events
         where ${input.nameFilter}
           and not_before <= $2
           and ${UNSETTLED}
           and (claimed_at is null or greatest(claimed_at, renewed_at) < $3)
           and ($6::text[] is null or tags <@ $6::text[])
         order by id
         limit $4
         for update skip locked
       ), claimed as (
         update events set claimed_at = $2, claimed_by = $5
         from candidate where events.id = candidate.id
         returning events.*
       )
       select * from claimed order by id`,
      [input.nameFilterValue, now, staleBefore, input.limit, input.claimedBy, input.tags ?? null],
    );

    return rows.map(toEvent);
  }

  async renew(id: string, claimedBy: string): Promise<boolean> {
    const { rowCount } = await this.deps.connection.query(
      `update events set renewed_at = $2
       where id = $1 and ${heldBy("$3")}`,
      [id, this.now(), claimedBy],
    );

    return rowCount === 1;
  }

  async ack(id: string, claimedBy?: string): Promise<void> {
    await this.deps.connection.query(
      `update events set acked_at = $2
       where id = $1 and ${mayBeChangedBy("$3")}`,
      [id, this.now(), claimedBy ?? null],
    );
  }

  /** Requeues with exponential backoff, unclaimed, unless the max attempts are already spent. */
  async fail(id: string, error: string, claimedBy?: string): Promise<void> {
    const attempts = await this.attemptsOf(id);

    const next = nextAttempt(attempts, this.now());

    if (next.kind === "dead") return this.deadLetter(id, error, claimedBy);

    await this.deps.connection.query(
      `update events set attempts = attempts + 1, last_error = $2, not_before = $3, claimed_at = null
       where id = $1 and ${mayBeChangedBy("$4")}`,
      [id, error, next.availableAt, claimedBy ?? null],
    );
  }

  /** No retry: an unknown event name, for instance, would never succeed. */
  async deadLetter(id: string, error: string, claimedBy?: string): Promise<void> {
    await this.deps.connection.query(
      `update events set attempts = attempts + 1, last_error = $2, dead_at = $3, claimed_at = null
       where id = $1 and ${mayBeChangedBy("$4")}`,
      [id, error, this.now(), claimedBy ?? null],
    );
  }

  private async attemptsOf(id: string): Promise<number> {
    const { rows } = await this.deps.connection.query(`select attempts from events where id = $1`, [id]);

    return (rows[0]?.attempts as number | undefined) ?? 0;
  }

  /** Drops a stopped run's unclaimed events, except those in KEPT_ON_STOP; a claimed one is left for its worker to fail or ack. */
  async dropQueued(runId: string): Promise<void> {
    await this.deps.connection.query(
      `update events set dropped_at = $2
       where run_id = $1 and ${UNSETTLED} and claimed_at is null
         and name <> all($3::text[]) and not starts_with(name, $4)`,
      [runId, this.now(), KEPT_ON_STOP.names, KEPT_ON_STOP.prefix],
    );
  }

  /** Every unsettled station_run.dispatch no worker has ever claimed (claimed_by is never cleared), claimable for more than UNCLAIMED_DISPATCH_MINUTES: a sweep's cue that no worker offers its tags. */
  async unclaimedDispatches(now: Date): Promise<FloorEvent[]> {
    const before = new Date(now.getTime() - UNCLAIMED_DISPATCH_MS);

    const { rows } = await this.deps.connection.query(
      `select * from events
       where name = 'station_run.dispatch'
         and claimed_by is null and ${UNSETTLED}
         and greatest(created_at, not_before) < $1`,
      [before],
    );

    return rows.map(toEvent);
  }

  /** Drops every unresolved event of this name, and keeps its dedupe key, so a post repeating that key is answered with the dropped event; a claimed one is left for its worker to fail or ack. */
  async dropByName(name: string): Promise<void> {
    await this.deps.connection.query(
      `update events set dropped_at = $2
       where name = $1 and ${UNSETTLED} and claimed_at is null`,
      [name, this.now()],
    );
  }

  async unsettledByName(name: string): Promise<FloorEvent[]> {
    const { rows } = await this.deps.connection.query(`select * from events where name = $1 and ${UNSETTLED}`, [name]);

    return rows.map(toEvent);
  }

  /** The one unresolved event of this name due furthest out: a schedule's own cadence event, distinct from an extra triggered one due now. */
  async pendingByName(name: string): Promise<FloorEvent | null> {
    const { rows } = await this.deps.connection.query(
      `select * from events
       where name = $1 and ${UNSETTLED}
       order by not_before desc, id desc
       limit 1`,
      [name],
    );

    return rows[0] ? toEvent(rows[0]) : null;
  }

  /** The tags for this visit's abort, when a worker ever claimed its dispatch: only then may something of the visit exist outside the floor. Null when nobody did. A failed dispatch loses claimed_at, so claimed_by tells. */
  async claimedDispatchTags(visit: Pick<Visit, "id" | "runId">): Promise<string[] | null> {
    const { rows } = await this.deps.connection.query(
      `select tags, claimed_by from events
       where name = 'station_run.dispatch' and run_id = $2 and payload->>'visitId' = $1 and claimed_by is not null
       limit 1`,
      [visit.id, visit.runId],
    );

    return rows[0] ? abortTags(rows[0].tags as string[], rows[0].claimed_by as string) : null;
  }

  /** Pending agent dispatches only: one a worker has claimed is being worked on, and a service station's has nothing to do with a model provider. Never pulls a later `not_before` earlier. */
  async deferPendingAgentDispatches(heldUntil: Date): Promise<void> {
    await this.deps.connection.query(
      `update events set not_before = greatest(not_before, $1)
       where name = 'station_run.dispatch' and tags @> array['kind:agent']
         and claimed_at is null and ${UNSETTLED}`,
      [heldUntil],
    );
  }

  /** For GET /metrics: due, unclaimed-or-not work, the same condition as the `events_claimable` index (not_before is a scheduling detail, not queue depth). */
  async claimableCount(): Promise<number> {
    const { rows } = await this.deps.connection.query<{ count: string }>(
      `select count(*) as count from events where ${UNSETTLED}`,
    );

    return Number(rows[0]!.count);
  }

  /** For GET /metrics: every event that gave up rather than being retried. */
  async deadCount(): Promise<number> {
    const { rows } = await this.deps.connection.query<{ count: string }>(`select count(*) as count from events where dead_at is not null`);

    return Number(rows[0]!.count);
  }

  async get(id: string): Promise<FloorEvent | null> {
    const { rows } = await this.deps.connection.query(`select * from events where id = $1`, [id]);

    return rows[0] ? toEvent(rows[0]) : null;
  }

  async noteAnswered(id: string, visitId: string): Promise<void> {
    await this.deps.connection.query(NOTE_ANSWERED, [id, visitId]);
  }

  async listByRun(runId: string): Promise<FloorEvent[]> {
    const { rows } = await this.deps.connection.query(
      `select * from events where run_id = $1 order by id`,
      [runId],
    );

    return rows.map(toEvent);
  }

  /** Forward pages by id, oldest first, filtered by any of after/name/runId/visitId. */
  async feed(filter: EventsFeedFilter): Promise<EventsFeedPage> {
    const conditions: string[] = [];
    const values: unknown[] = [];

    addCondition(conditions, values, "id > $%::bigint", filter.after);
    addCondition(conditions, values, "name = $%", filter.name);
    addCondition(conditions, values, "run_id = $%", filter.runId);
    addCondition(conditions, values, "payload->>'visitId' = $%", filter.visitId);
    values.push(filter.limit);
    const where = conditions.length > 0 ? `where ${conditions.join(" and ")}` : "";

    const { rows } = await this.deps.connection.query(
      `select * from events ${where} order by id asc limit $${values.length}`,
      values,
    );
    const matchedEvents = rows.map(toEvent);

    return { items: matchedEvents, nextCursor: matchedEvents.length === filter.limit ? matchedEvents.at(-1)!.id : null };
  }
}

export interface EventsFeedFilter {
  after?: string;
  name?: string;
  runId?: string;
  visitId?: string;
  limit: number;
}

export interface EventsFeedPage {
  items: FloorEvent[];
  nextCursor: string | null;
}

// Written back onto the event so a reader of the queue can tell which visits it answered; the visit itself only says `event:<name>`. A list, since one event can answer several waiting nodes.
const NOTE_ANSWERED = `update events set payload = payload || jsonb_build_object('answeredVisitIds', coalesce(payload->'answeredVisitIds', '[]'::jsonb) || jsonb_build_array($2::text)) where id = $1`;
