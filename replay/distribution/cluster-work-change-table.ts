// From each rule that fires in cluster-change.maude to what the agent or a service does.
import type { FloorBackend } from "../floor.js";
import { ownToken, serviceToken, type ModelVisit } from "./cluster-work-agent.js";
import { ChangeReplay } from "./cluster-work-change.js";

export function changeTable(backend: FloorBackend) {
  let replay: ChangeReplay;

  const start = async (clusterToken: unknown[], visitDispatch: [ModelVisit, string][]) => {
    replay = await ChangeReplay.open(backend, clusterToken.length > 0 ? ownToken : serviceToken, visitDispatch[0]![0]);
  };

  const claim = () => replay.claim();
  const apply = () => replay.apply();
  const fail = () => replay.fail();
  const pause = () => replay.pause();

  return {
    read: () => replay.read(),
    table: {
      start,
      "distribution-cluster-claims-change": claim,
      "distribution-cluster-applies-latest": apply,
      "distribution-change-fails": fail,
      "distribution-cluster-is-paused": pause,
    },
  };
}
