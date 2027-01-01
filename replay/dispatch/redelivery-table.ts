// From each rule of redelivery.maude to the step of the replay that does it. Every replay starts on a floor and an apiserver of its own.
import type { FloorBackend } from "../floor.js";
import { RedeliveryReplay, type Cluster, type Visit } from "./redelivery-replay.js";

export function redeliveryTable(backend: FloorBackend) {
  let replay: RedeliveryReplay;

  const open = async (visitDispatch: [Visit, string][], cluster: Cluster) => {
    replay = await RedeliveryReplay.open(backend, visitDispatch[0]![0], cluster);
  };

  // Whether the apiserver already holds the Agent is the cluster's to know, so both rules are the one launch.
  const launches = () => replay.answer({});
  const claims = () => replay.claim();
  const failsBack = () => replay.answer({ refusing: true });
  const losesSecondBrief = () => replay.answer({ losingFloor: true });
  const shared = { "dispatch-worker-claims": claims, "dispatch-launch-fails-back": failsBack, "dispatch-second-brief-is-unreachable": losesSecondBrief };

  return {
    read: () => replay.read(),
    fresh: {
      start: (visitDispatch: [Visit, string][]) => open(visitDispatch, "empty"),
      ...shared,
      "dispatch-cluster-agent-creates-agent": launches,
      "dispatch-delivered-again-finds-agent": launches,
    },
    found: {
      start: (visitDispatch: [Visit, string][]) => open(visitDispatch, "agent there"),
      ...shared,
      "dispatch-delivered-again-finds-agent": launches,
    },
  };
}
