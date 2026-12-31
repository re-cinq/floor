// From each rule that fires in cluster-work.maude to what the agent or a service does.
import type { FloorBackend } from "../floor.js";
import { ownToken, serviceToken, type ModelVisit } from "./cluster-work-agent.js";
import { DispatchReplay } from "./cluster-work-dispatch.js";

export function dispatchTable(backend: FloorBackend) {
  let replay: DispatchReplay;

  const start = async (clusterToken: unknown[], visitDispatch: [ModelVisit, string][], visitAbort: ModelVisit[], clusterPaused: string[]) => {
    replay = await DispatchReplay.open(backend, clusterToken.length > 0 ? ownToken : serviceToken, visitDispatch[0]![0]);
    if (clusterPaused.length > 0) await replay.startPaused();
    if (visitAbort.length > 0) await replay.startCancelled();
  };

  const claim = () => replay.claim();
  const launch = () => replay.launch();
  const pause = () => replay.pause();
  const putBack = () => replay.putBack();

  return {
    read: () => replay.read(),
    table: {
      start,
      "distribution-agent-claims-dispatch": claim,
      "distribution-agent-claims-abort": claim,
      "distribution-agent-launches-visit": launch,
      "distribution-cluster-is-paused": pause,
      "distribution-cluster-is-put-back": putBack,
    },
  };
}
