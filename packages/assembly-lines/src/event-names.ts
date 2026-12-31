// The names of the events the floor routes, by whom handles them.
export const DISPATCH_EVENT = "station_run.dispatch";
export const REPORTED_EVENT = "station_run.reported";
export const RUN_SETTLED_EVENT = "internal.run.settled";
// The event names workers claim by tag; every other name is the floor's own loop's to handle. A changed agent definition is one event per cluster, tagged with it.
export const WORKER_EVENT_NAMES = [DISPATCH_EVENT, "station_run.abort", "agent_definition.changed"];
// What a paused cluster still claims: everything but new work.
export const PAUSED_WORKER_EVENT_NAMES = WORKER_EVENT_NAMES.filter((name) => name !== DISPATCH_EVENT);
// The floor finds its own events by these keys, and the queue keeps one event a key, so no caller may post one first.
const RESERVED_KEY_PREFIXES = ["schedule:", "station_run.", "internal."];

export function reportKey(visitId: string): string {
  return `${REPORTED_EVENT}:${visitId}`;
}

export function abortKey(visitId: string): string {
  return `station_run.abort:${visitId}`;
}

// The one reserved key a caller posts is a visit's own report key, on that visit's report.
export function keyRefusalOf(event: { name: string; payload: Record<string, unknown>; dedupeKey?: string }): string | undefined {
  const prefix = RESERVED_KEY_PREFIXES.find((reserved) => event.dedupeKey?.startsWith(reserved));
  const isOwnReport = event.name === REPORTED_EVENT && event.dedupeKey === reportKey(String(event.payload.visitId));

  if (prefix === undefined || isOwnReport) return undefined;

  return `a dedupeKey that begins with "${prefix}" is the floor's own to set`;
}
