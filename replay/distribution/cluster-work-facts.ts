// What the floor holds of the desk visit and of its agent's cluster, said as the facts of the model.
import type { FloorEvent } from "@floor/store";
import { call } from "../floor.js";
import { CLUSTER, DEFINITION, START_MS, type ClusterAgent } from "./cluster-work-agent.js";

const MINUTE_MS = 60_000;

interface ListedCluster {
  id: string;
  paused: boolean;
  ownToken: boolean;
  lastSeenAt: Date;
}

export function standingOf({ ackedAt, deadAt, droppedAt, claimedAt }: FloorEvent): string {
  if (deadAt || droppedAt) return "dead";
  if (ackedAt) return "acked";

  return claimedAt ? "claimed" : "queued";
}

export async function clusterFacts({ floor }: ClusterAgent) {
  const { result } = await call(floor, { method: "GET", url: "/clusters" });
  const listed = result as ListedCluster[];

  return {
    cluster: listed.map(({ id, lastSeenAt }) => [id, { seenAt: Math.round((new Date(lastSeenAt).getTime() - START_MS) / MINUTE_MS) }]),
    clusterPaused: listed.filter(({ paused }) => paused).map(({ id }) => id),
    clusterToken: listed.filter(({ ownToken }) => ownToken).map(({ id }) => [id, 1]),
  };
}

export async function dispatchFacts<Visit>(agent: ClusterAgent, visit: Visit) {
  const dispatches = await agent.dispatches();

  return { visitDispatch: dispatches.map((event) => [visit, standingOf(event)]) };
}

export async function abortWaits({ floor, runId }: ClusterAgent): Promise<boolean> {
  const events = await floor.events.listByRun(runId);

  return events.some((event) => event.name === "station_run.abort" && standingOf(event) === "queued");
}

export async function changeFacts(agent: ClusterAgent) {
  const { definitions, clusters } = agent.floor;
  const [changes, holdings, versions] = await Promise.all([agent.changes(), clusters.holdings(DEFINITION), definitions.versions("agent_definition", DEFINITION)]);
  // One version was ever put, so its number is its place among the versions: 1.
  const numberOf = (hash: string) => versions.findIndex((version) => version.hash === hash) + 1;

  return {
    definitionLatest: [[DEFINITION, versions.length]],
    definitionChange: changes.map((event) => [DEFINITION, CLUSTER, numberOf((event.payload as { hash: string }).hash), standingOf(event)]),
    clusterHolds: holdings.map(({ clusterId, hash }) => [clusterId, DEFINITION, numberOf(hash)]),
  };
}
