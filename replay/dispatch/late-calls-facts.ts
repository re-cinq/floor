// What the queue holds of the dispatch, said as the facts of the model, and the words the replay and the queue share.
import { MAX_EVENT_ATTEMPTS } from "@re-cinq/floor-assembly-lines";
import type { FloorEvent } from "../../packages/store/src/events.js";
import type { ClaimRequest } from "../event-queues.js";

const ATTEMPTS_LEFT = 2;

export const ATTEMPTS_SPENT = MAX_EVENT_ATTEMPTS - ATTEMPTS_LEFT;
export const DISPATCH = "station_run.dispatch";
export const STATION_TAG = "station:replayed";
export const REPLICAS = ["service", "otherService"] as const;
export const LAUNCH_ERROR = "the launch failed";
export const PERMANENT_ERROR = "failed for good";

export interface Observed {
  stale: boolean;
  working: Set<string>;
  ackedWithoutClaim: Set<string>;
  failedWithoutClaim: Set<string>;
}

/** The two replicas offer the station's tag; every other worker of the model offers an agent's. */
export function claimBy(claimedBy: string): ClaimRequest {
  const offersStation = REPLICAS.some((replica) => replica === claimedBy);

  return { names: [DISPATCH], tags: [offersStation ? STATION_TAG : "kind:agent"], limit: 1, claimedBy };
}

export function holderOf(event: FloorEvent): string | null {
  const settled = event.ackedAt !== null || event.deadAt !== null;

  return event.claimedAt === null || settled ? null : event.claimedBy;
}

/** Whether a call changed the dispatch: it was acked, or an attempt was counted. */
export function isTaken(before: FloorEvent, after: FloorEvent): boolean {
  return (before.ackedAt === null && after.ackedAt !== null) || before.attempts !== after.attempts;
}

/** ackedWhenDead is a fact no rule of the model makes any more, so it is returned only when the queue has it. */
export function factsOf(event: FloorEvent, visit: Record<string, unknown>, observed: Observed) {
  const ofVisit = (values: Set<string>) => [...values].map((value) => [visit, value]);
  const holder = holderOf(event);
  const failed = failedLaunchesOf(event);

  return {
    visitDispatch: [[visit, standingOf(event)]],
    routingClaimedOpen: claimedEver(event, visit),
    dispatchClaim: holder === null ? [] : [[visit, holder]],
    staleClaim: observed.stale ? [visit] : [],
    failedLaunches: failed > 0 ? [[visit, failed]] : [],
    ...(event.deadAt !== null && event.ackedAt !== null ? { ackedWhenDead: [visit] } : {}),
    handlerStarted: ofVisit(observed.working),
    ackedWithoutClaim: ofVisit(observed.ackedWithoutClaim),
    failedWithoutClaim: ofVisit(observed.failedWithoutClaim),
  };
}

/** The queue remembers who claimed last, after the claim is failed back or acked too. */
function claimedEver({ claimedBy }: FloorEvent, visit: Record<string, unknown>) {
  return claimedBy === null ? [] : [visit];
}

function standingOf(event: FloorEvent): string | { queuedAfter: number } {
  if (event.deadAt !== null) return "dead";
  if (event.ackedAt !== null) return "acked";
  if (event.claimedAt !== null) return "claimed";

  return event.attempts === ATTEMPTS_SPENT ? "queued" : { queuedAfter: event.attempts - ATTEMPTS_SPENT };
}

/** A dead-letter counts an attempt of its own, which is no failed launch. */
function failedLaunchesOf(event: FloorEvent): number {
  return event.attempts - ATTEMPTS_SPENT - (event.lastError === PERMANENT_ERROR ? 1 : 0);
}
