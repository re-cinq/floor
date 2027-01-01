// The rules of clusters.maude are the create, register and claim routes.
import type { FloorBackend } from "../floor.js";
import { ClustersReplay, type Given } from "./clusters-replay.js";

export function clustersTable(backend: FloorBackend) {
  let replay: ClustersReplay;

  const start = async (cluster: Given["cluster"], clusterToCreate: string[], clusterPaused: string[], olderAgent: string[]) => {
    replay = await ClustersReplay.open(backend, { cluster, clusterToCreate, clusterPaused, olderAgent });
  };

  return { read: () => replay.facts(), table: { start, ...stepsOn(() => replay) } };
}

function stepsOn(replay: () => ClustersReplay) {
  const clusterIsCreated = (cluster: string) => replay().create(cluster);
  const clusterAgentRegisters = (cluster: string) => replay().register(cluster);
  const presenceWorkerClaimsByTag = (cluster: string) => replay().claim(cluster);

  return {
    "cluster-is-created": clusterIsCreated,
    "cluster-agent-registers": clusterAgentRegisters,
    "presence-worker-claims-by-tag": presenceWorkerClaimsByTag,
  };
}
