// The line the replay walks, the two lines that start on the run's internal events, and the run brought to the state a start of the model names.
import type { LineBody, StationBody, Visit } from "@floor/store";
import { NEXT_START, DISPATCH, ABORT, claimOfVisit, handle } from "./stopping-queue.js";
import type { ReplayedStores } from "./stopping-stores.js";
import type { VisitName } from "./stopping-facts.js";

const LINE: LineBody = {
  entry: "worked",
  exit: "done",
  args: {},
  nodes: [{ id: "worked", station: "worked" }, { id: "next", station: "next", start: NEXT_START }, { id: "done" }],
  edges: [{ from: "worked", to: "next", on: "success" }, { from: "next", to: "done", on: "success" }],
};

const STATION: StationBody = { kind: "service", outcomes: ["success"], needs: [], produces: [] };

export interface World {
  visit: [VisitName, string][];
  visitDispatch: [VisitName, string][];
}

/** A visit with an Agent is held by a cluster, which claims under its tag; any other worker names no cluster. */
export function holderOf({ agentResource }: { agentResource: VisitName[] }): string {
  return agentResource.length > 0 ? "cluster:east" : "the-holder";
}

export const OTHER_WORKER = "cluster:west";

/** The id of the run, its first node opened as the loop opens it. */
export async function begin(stores: ReplayedStores): Promise<string> {
  const { definitions, runs, events } = stores;

  await Promise.all([definitions.put("station", "worked", STATION), definitions.put("station", "next", STATION)]);
  await definitions.put("line", "replayed", LINE);
  await definitions.put("line", "listener", startedOn("internal.run.started"));
  await definitions.put("line", "follower", startedOn("internal.run.settled"));
  const { run } = await runs.start({ lineId: "replayed", repo: "github.com/re-cinq/floor", startItems: {} });
  const [entryStart] = await events.claim({ names: ["node.worked.start"], limit: 1, claimedBy: "the-loop" });

  await runs.openVisit(run.id, "worked", 1);
  await events.ack(entryStart!.id);

  return run.id;
}

function startedOn(name: string): LineBody {
  return { ...LINE, start: { on: [name], args: {} } };
}

/** Reports the first visit as a worker that claimed and acked its dispatch does. */
export async function reportFirst(stores: ReplayedStores, runId: string, holder: string): Promise<void> {
  const [first] = await stores.runs.visits(runId);
  const dispatch = await claimOfVisit(stores.events, DISPATCH, first!, holder);

  await stores.events.ack(dispatch!.id);
  await stores.runs.report(first!.id, { outcome: "success" });
}

export async function openNext(stores: ReplayedStores): Promise<void> {
  await handle(stores, NEXT_START);
}

/** A worker claims the abort of the visit and acks it; false when the queue has none to give. */
export async function settleAbort(stores: ReplayedStores, visit: Visit, claimedBy: string): Promise<boolean> {
  const abort = await claimOfVisit(stores.events, ABORT, visit, claimedBy);

  if (!abort) return false;
  await stores.events.ack(abort.id, claimedBy);

  return true;
}
