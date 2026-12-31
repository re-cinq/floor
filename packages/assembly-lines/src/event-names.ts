// The names of the events the floor routes, by whom handles them.
export const DISPATCH_EVENT = "station_run.dispatch";
export const REPORTED_EVENT = "station_run.reported";
export const RUN_SETTLED_EVENT = "internal.run.settled";
// The event names workers claim by tag; every other name is the floor's own loop's to handle. A changed agent definition is one event per cluster, tagged with it.
export const WORKER_EVENT_NAMES = [DISPATCH_EVENT, "station_run.abort", "agent_definition.changed"];
// What a paused cluster still claims: everything but new work.
export const PAUSED_WORKER_EVENT_NAMES = WORKER_EVENT_NAMES.filter((name) => name !== DISPATCH_EVENT);
