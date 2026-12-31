// From each rule that fires in registering.maude to the step of the replay that does it.
import type { FloorBackend } from "../blobs/floor.js";
import { RegisteringReplay } from "./registering-replay.js";

export function registeringTable(backend: FloorBackend) {
  let replay: RegisteringReplay;

  const start = async (now: number[], clusterRemovalAsked: string[]) => {
    replay = await RegisteringReplay.open(backend, now[0]!, clusterRemovalAsked);
  };

  const registerFewer = (cluster: string) => replay.register(cluster, "fewer");
  const registerCreated = (cluster: string) => replay.register(cluster, "created");
  const remove = (cluster: string) => replay.remove(cluster);

  return {
    read: () => replay.facts(),
    table: {
      start,
      "distribution-agent-registers-fewer-tags": registerFewer,
      "distribution-agent-registers-created-tags": registerCreated,
      "distribution-cluster-is-removed": remove,
    },
  };
}
