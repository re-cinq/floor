// What a run did at each station: how often it came, and how its last closed visit ended.
import type { Visit } from "./taken-lines.js";

export interface StationVisits {
  count: number;
  outcome?: string;
  open: boolean;
  waiting?: string;
}

export function stationVisitsOf(
  visits: readonly Visit[],
): ReadonlyMap<string, StationVisits> {
  return [...visits]
    .sort((earlier, later) => earlier.iteration - later.iteration)
    .reduce(
      (stations, visit) =>
        stations.set(
          visit.nodeId,
          afterVisit(stations.get(visit.nodeId), visit),
        ),
      new Map<string, StationVisits>(),
    );
}

function afterVisit(
  before: StationVisits | undefined,
  visit: Visit,
): StationVisits {
  return {
    count: (before?.count ?? 0) + 1,
    outcome: visit.open ? before?.outcome : visit.outcome,
    open: visit.open,
  };
}

export function withWaiting(
  stations: ReadonlyMap<string, StationVisits>,
  waiting: Readonly<Record<string, string>> = {},
): ReadonlyMap<string, StationVisits> {
  return new Map(
    [...stations].map(([nodeId, status]) => [
      nodeId,
      status.open && nodeId in waiting
        ? { ...status, waiting: waiting[nodeId] }
        : status,
    ]),
  );
}
