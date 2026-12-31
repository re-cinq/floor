// What a cluster holds on the queue, told by the name its claims are recorded under.
import { DISPATCH_EVENT } from "@re-cinq/floor-assembly-lines";
import type { FloorEvent } from "@floor/store";
import type { Credentials } from "../auth.js";
import type { Deps } from "../deps.js";

// One dispatch is enqueued per visit; the limit only bounds what a service token may have posted under the same name.
const DISPATCH_LIMIT = 200;

export function clusterClaimant(clusterId: string): string {
  return `cluster:${clusterId}`;
}

export function isClaimedBy(event: FloorEvent, clusterId: string): boolean {
  return event.claimedBy === clusterClaimant(clusterId);
}

/** Why this caller may not read this visit's brief, or null when it may: a cluster token only while its cluster holds the visit's dispatch. */
export async function refusalForUnheldDispatch(deps: Deps, credentials: Credentials, visitId: string): Promise<string | null> {
  if (credentials.kind !== "cluster") return null;
  const dispatches = await deps.events.feed({ name: DISPATCH_EVENT, visitId, limit: DISPATCH_LIMIT });

  return dispatches.items.some((event) => isHeldBy(event, credentials.clusterId)) ? null : "a cluster token may only read the brief of a visit whose dispatch its own cluster holds";
}

// claimedAt as well as claimedBy: a dispatch failed back keeps the name of who failed it.
function isHeldBy(event: FloorEvent, clusterId: string): boolean {
  return isClaimedBy(event, clusterId) && event.claimedAt !== null && [event.ackedAt, event.deadAt, event.droppedAt].every((settledAt) => settledAt === null);
}
