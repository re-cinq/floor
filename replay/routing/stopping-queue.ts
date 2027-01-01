// What the replay does with the queue: the real dispatcher handed one name, a worker that claims one visit's event, and what the queue still holds.
import type { EventQueue, FloorEvent, Visit } from "@floor/store";
import { Dispatcher } from "../../apps/api/src/engine/dispatcher.js";
import type { ReplayedStores } from "./stopping-stores.js";

export const DISPATCH = "station_run.dispatch";
export const ABORT = "station_run.abort";
export const REPORTED = "station_run.reported";
export const RUN_STARTED = "internal.run.started";
export const RUN_SETTLED = "internal.run.settled";
export const NEXT_START = "manual.replayed.next";
export const STATION_TAGS = ["station:worked", "station:next"];

export function tagOf(nodeId: string): string {
  return `station:${nodeId}`;
}

const CLAIM_LIMIT = 10;

export function isWaiting(event: FloorEvent): boolean {
  return event.ackedAt === null && event.deadAt === null && event.droppedAt === null;
}

export function visitIdOf(event: FloorEvent): string {
  return (event.payload as { visitId: string }).visitId;
}

/** One pass of the loop over the events of one name: what else waits is left for the step that handles it. */
export async function handle(stores: ReplayedStores, name: string): Promise<void> {
  const events: EventQueue = Object.assign(Object.create(stores.events) as EventQueue, {
    claimExcept: ({ limit, claimedBy }: { limit: number; claimedBy: string }) => stores.events.claim({ names: [name], limit, claimedBy }),
  });

  await new Dispatcher({ ...stores, events, claimedBy: "the-loop" }).tick();
}

/** Claims with the tag of the visit's station, so that the dispatch of another visit stays where it is, and with the worker's own, which only a cluster's abort asks for. */
export async function claimOfVisit(events: EventQueue, name: string, visit: Pick<Visit, "id" | "nodeId">, claimedBy: string): Promise<FloorEvent | undefined> {
  const claimed = await events.claim({ names: [name], tags: [tagOf(visit.nodeId), claimedBy], limit: CLAIM_LIMIT, claimedBy });

  return claimed.find((event) => visitIdOf(event) === visit.id);
}
