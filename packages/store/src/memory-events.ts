// The event queue in memory, for runs with no database: its filters mirror the SQL in events.ts and change with it.

import { nextAttempt } from "./event-retry.js";
import { toJsonForm } from "./json-form.js";
import { CLAIM_STALE_MS, UNCLAIMED_DISPATCH_MS, type EnqueueInput, type EventQueue, type EventsFeedFilter, type EventsFeedPage, type FloorEvent } from "./events.js";
import type { Visit } from "./types.js";

export interface MemoryEventState {
  events: FloorEvent[];
  lastId: number;
  /** The renewed_at column, by event id; optional so that a snapshot saved without it still loads. */
  renewals?: Map<string, Date>;
}

export function createMemoryEventState(): MemoryEventState {
  return { events: [], lastId: 0 };
}

export interface MemoryEventStoreDeps {
  state: MemoryEventState;
  now: () => Date;
  /** When a run settled (null while open, undefined if unknown). */
  settledAt: (runId: string) => Date | null | undefined;
  /** The ids of a run's visits that have a report. */
  reportedVisitIds?: (runId: string) => string[];
  /** The triggers of migration 0012: told when a worker claims, or the queue dead-letters, the dispatch of a run's visit. */
  onDispatchChanged?: (kind: "visit_claimed" | "visit_gave_up", runId: string, visitId: string) => void;
}

/** The delete in events-retention.ts: a non-internal event of a run that settled before the cutoff. */
function isReapableEvent(event: FloorEvent, settledAt: Date | null | undefined, settledBefore: Date): boolean {
  return event.runId !== null && !event.name.startsWith("internal.") && settledAt !== undefined && settledAt !== null && settledAt < settledBefore;
}

/** What a stop leaves queued: a report, an internal event, the abort of a visit that has reported. */
function tellsOfRun(event: FloorEvent, reportedVisitIds: Set<string>): boolean {
  if (event.name === "station_run.reported" || event.name.startsWith("internal.")) return true;

  return event.name === "station_run.abort" && reportedVisitIds.has((event.payload as { visitId?: string }).visitId ?? "");
}

function withAnsweredVisit(payload: Record<string, unknown>, visitId: string): Record<string, unknown> {
  return { ...payload, answeredVisitIds: [...jsonbArrayOf(payload.answeredVisitIds), visitId] };
}

// Mirrors jsonb `||`: an absent key starts a new array, an array is appended to, any other value becomes the first element.
function jsonbArrayOf(value: unknown): unknown[] {
  if (value === undefined) return [];

  return Array.isArray(value) ? value : [value];
}

function toNewEvent(id: string, input: EnqueueInput, now: Date): FloorEvent {
  return {
    id,
    name: input.name,
    payload: toJsonForm(input.payload),
    dedupeKey: input.dedupeKey ?? null,
    tags: [...(input.tags ?? [])],
    runId: input.runId ?? null,
    availableAt: input.availableAt ?? now,
    createdAt: now,
    claimedAt: null,
    claimedBy: null,
    ackedAt: null,
    attempts: 0,
    lastError: null,
    deadAt: null,
    droppedAt: null,
  };
}

interface ClaimRequest {
  matchesName: (name: string) => boolean;
  offeredTags?: string[];
  now: Date;
  renewals?: Map<string, Date>;
}

function isClaimable(event: FloorEvent, request: ClaimRequest): boolean {
  return request.matchesName(event.name) && isDue(event, request.now) && !isSettled(event) && !hasFreshClaim(event, request) && offersAllTags(event, request.offeredTags);
}

function isDue(event: FloorEvent, now: Date): boolean {
  return event.availableAt <= now;
}

/** A claim made or renewed within CLAIM_STALE_MS still belongs to its worker; otherwise it is up for grabs again. */
function hasFreshClaim(event: FloorEvent, { now, renewals }: ClaimRequest): boolean {
  if (event.claimedAt === null) return false;

  return (renewals?.get(event.id) ?? event.claimedAt).getTime() >= now.getTime() - CLAIM_STALE_MS;
}

function isHeldBy(event: FloorEvent, worker: string): boolean {
  return event.claimedBy === worker && !isUnclaimed(event) && !isSettled(event);
}

/** A settled event never changes; a call naming no worker changes any other, whoever holds it. */
function mayBeChangedBy(event: FloorEvent, worker: string | undefined): boolean {
  return !isSettled(event) && (worker === undefined || isHeldBy(event, worker));
}

function offersAllTags(event: FloorEvent, offeredTags: string[] | undefined): boolean {
  return offeredTags === undefined || event.tags.every((tag) => offeredTags.includes(tag));
}

/** A dispatch no worker claimed within UNCLAIMED_DISPATCH_MS of its creation. */
function isOverdueDispatch(event: FloorEvent, now: Date): boolean {
  return event.name === "station_run.dispatch" && isUnclaimed(event) && !isSettled(event) && event.createdAt.getTime() < now.getTime() - UNCLAIMED_DISPATCH_MS;
}

function isSettled(event: FloorEvent): boolean {
  return event.ackedAt !== null || event.deadAt !== null || event.droppedAt !== null;
}

function isUnclaimed(event: FloorEvent): boolean {
  return event.claimedAt === null;
}

function matchesFeedFilter(event: FloorEvent, filter: EventsFeedFilter): boolean {
  return isAfterCursor(event, filter.after) && isOfVisit(event, filter.visitId) && (filter.name ?? event.name) === event.name && (filter.runId ?? event.runId) === event.runId;
}

function isAfterCursor(event: FloorEvent, after: string | undefined): boolean {
  return after === undefined || Number(event.id) > Number(after);
}

function isOfVisit(event: FloorEvent, visitId: string | undefined): boolean {
  return visitId === undefined || (event.payload as { visitId?: unknown }).visitId === visitId;
}

function wasTaken({ claimedAt, ackedAt, deadAt, claimedBy }: FloorEvent): boolean {
  return claimedAt !== null || ackedAt !== null || (deadAt !== null && claimedBy !== null);
}

export class MemoryEventStore implements EventQueue {
  constructor(private readonly deps: MemoryEventStoreDeps) {}

  async claimedDispatchTags(visit: Pick<Visit, "id" | "runId">): Promise<string[] | null> {
    const claimed = this.deps.state.events.find((event) => event.name === "station_run.dispatch" && event.runId === visit.runId && isOfVisit(event, visit.id) && wasTaken(event));

    return claimed ? [...claimed.tags] : null;
  }

  async deferPendingAgentDispatches(heldUntil: Date): Promise<void> {
    const pending = this.deps.state.events.filter((event) => event.name === "station_run.dispatch" && event.tags.includes("kind:agent") && isUnclaimed(event) && !isSettled(event));

    for (const event of pending) {
      if (event.availableAt < heldUntil) event.availableAt = heldUntil;
    }
  }

  /** Idempotent on `dedupeKey`, like the Postgres store. */
  async enqueue(input: EnqueueInput): Promise<FloorEvent> {
    const { state } = this.deps;
    const existing = input.dedupeKey === undefined ? undefined : state.events.find((event) => event.dedupeKey === input.dedupeKey);

    if (existing) return structuredClone(existing);

    state.lastId += 1;
    const event = toNewEvent(String(state.lastId), input, this.deps.now());
    state.events.push(event);

    return structuredClone(event);
  }

  async get(id: string): Promise<FloorEvent | null> {
    const found = this.find(id);

    return found ? structuredClone(found) : null;
  }

  async reapSettledRunEvents(settledBefore: Date): Promise<number> {
    const { state, settledAt } = this.deps;
    const runIds = new Set(state.events.flatMap((event) => (event.runId === null ? [] : [event.runId])));
    const settledAtByRun = new Map([...runIds].map((runId) => [runId, settledAt(runId)]));
    const isReaped = (event: FloorEvent) => isReapableEvent(event, settledAtByRun.get(event.runId ?? ""), settledBefore);
    const kept = state.events.filter((event) => !isReaped(event));
    const reaped = state.events.length - kept.length;

    for (const event of state.events.filter(isReaped)) state.renewals?.delete(event.id);
    state.events = kept;

    return reaped;
  }

  async claim(input: { names: string[]; tags?: string[]; limit: number; claimedBy: string }): Promise<FloorEvent[]> {
    return this.claimMatching({ matchesName: (name) => input.names.includes(name), offeredTags: input.tags }, input);
  }

  async claimExcept(input: { excludedNames: string[]; limit: number; claimedBy: string }): Promise<FloorEvent[]> {
    return this.claimMatching({ matchesName: (name) => !input.excludedNames.includes(name) }, input);
  }

  private claimMatching(filter: Omit<ClaimRequest, "now" | "renewals">, input: { limit: number; claimedBy: string }): FloorEvent[] {
    const now = this.deps.now();
    const claimed = this.deps.state.events.filter((event) => isClaimable(event, { ...filter, now, renewals: this.deps.state.renewals })).slice(0, input.limit);

    for (const event of claimed) {
      event.claimedAt = now;
      event.claimedBy = input.claimedBy;
      this.deps.state.renewals?.delete(event.id);
      if (event.name === "station_run.dispatch" && event.runId !== null) this.deps.onDispatchChanged?.("visit_claimed", event.runId,(event.payload as { visitId: string }).visitId);
    }

    return structuredClone(claimed);
  }

  async renew(id: string, claimedBy: string): Promise<boolean> {
    const { state } = this.deps;
    const event = this.find(id);

    if (!event || !isHeldBy(event, claimedBy)) return false;

    state.renewals ??= new Map();
    state.renewals.set(id, this.deps.now());

    return true;
  }

  async ack(id: string, claimedBy?: string): Promise<void> {
    const event = this.findChangeable(id, claimedBy);

    if (!event) return;

    event.ackedAt = this.deps.now();
  }

  /** Requeues with exponential backoff, unclaimed, unless the max attempts are already spent. */
  async fail(id: string, error: string, claimedBy?: string): Promise<void> {
    const event = this.findChangeable(id, claimedBy);

    if (!event) return;

    const next = nextAttempt(event.attempts, this.deps.now());

    if (next.kind === "dead") return this.deadLetter(id, error, claimedBy);

    event.attempts += 1;
    event.lastError = error;
    event.availableAt = next.availableAt;
    event.claimedAt = null;
  }

  async deadLetter(id: string, error: string, claimedBy?: string): Promise<void> {
    const event = this.findChangeable(id, claimedBy);

    if (!event) return;

    event.attempts += 1;
    event.lastError = error;
    event.deadAt = this.deps.now();
    event.claimedAt = null;
    if (event.name === "station_run.dispatch" && event.runId !== null) this.deps.onDispatchChanged?.("visit_gave_up", event.runId,(event.payload as { visitId: string }).visitId);
  }

  private find(id: string): FloorEvent | undefined {
    return this.deps.state.events.find((event) => event.id === id);
  }

  private findChangeable(id: string, claimedBy: string | undefined): FloorEvent | undefined {
    const event = this.find(id);

    return event && mayBeChangedBy(event, claimedBy) ? event : undefined;
  }

  /** A claimed event is left for its worker to fail or ack. */
  async dropQueued(runId: string): Promise<void> {
    const reported = new Set(this.deps.reportedVisitIds?.(runId) ?? []);

    this.dropUnclaimed((event) => event.runId === runId && !tellsOfRun(event, reported), () => undefined);
  }

  async unclaimedDispatches(now: Date): Promise<FloorEvent[]> {
    return structuredClone(this.deps.state.events.filter((event) => isOverdueDispatch(event, now)));
  }

  async dropByName(name: string): Promise<void> {
    this.dropUnclaimed(
      (event) => event.name === name,
      (event) => {
        event.dedupeKey = null;
      },
    );
  }

  private dropUnclaimed(isTarget: (event: FloorEvent) => boolean, alsoUpdate: (event: FloorEvent) => void): void {
    const now = this.deps.now();

    for (const event of this.deps.state.events.filter((candidate) => isTarget(candidate) && !isSettled(candidate) && isUnclaimed(candidate))) {
      event.droppedAt = now;
      alsoUpdate(event);
    }
  }

  async pendingByName(name: string): Promise<FloorEvent | null> {
    const pending = this.deps.state.events.filter((event) => event.name === name && !isSettled(event));
    const latest = pending.reduce<FloorEvent | null>((best, event) => (best === null || event.availableAt >= best.availableAt ? event : best), null);

    return latest ? structuredClone(latest) : null;
  }

  async claimableCount(): Promise<number> {
    return this.deps.state.events.filter((event) => !isSettled(event)).length;
  }

  async deadCount(): Promise<number> {
    return this.deps.state.events.filter((event) => event.deadAt !== null).length;
  }

  async noteAnswered(id: string, visitId: string): Promise<void> {
    const event = this.deps.state.events.find((candidate) => candidate.id === id);

    if (!event) return;
    // An answered event's payload is always an object: the POST /events schema is a z.record and OutsideEvent types it so.
    event.payload = toJsonForm(withAnsweredVisit(event.payload as Record<string, unknown>, visitId));
  }

  async listByRun(runId: string): Promise<FloorEvent[]> {
    return structuredClone(this.deps.state.events.filter((event) => event.runId === runId));
  }

  async feed(filter: EventsFeedFilter): Promise<EventsFeedPage> {
    const matchedEvents = this.deps.state.events
      .filter((event) => matchesFeedFilter(event, filter))
      .sort((left, right) => Number(left.id) - Number(right.id))
      .slice(0, filter.limit);

    return { items: structuredClone(matchedEvents), nextCursor: matchedEvents.length === filter.limit ? matchedEvents.at(-1)!.id : null };
  }
}
