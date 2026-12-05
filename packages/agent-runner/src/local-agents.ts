// The local agents entry: the claim loop beside a LocalCliLauncher, so agent stations run on the host with no cluster.
import { createVisitClient, visitToken, type FloorClient } from "@re-cinq/floor-client";
import { runClaimLoop, type ClaimLoopDeps } from "./claim-loop.js";
import type { LocalAgentsSettings } from "./local-agents-settings.js";
import { LocalCliLauncher } from "./local-cli-launcher.js";

export interface LocalAgentsDeps {
  floor: FloorClient;
  settings: LocalAgentsSettings;
  timings?: Pick<ClaimLoopDeps, "idleMs" | "maxIdleMs" | "endedGraceMs" | "endedCheckMs">;
  sleep: ClaimLoopDeps["sleep"];
  running?: ClaimLoopDeps["running"];
  onError?: ClaimLoopDeps["onError"];
}

export function runLocalAgents({ floor, settings, timings, sleep, running, onError }: LocalAgentsDeps): Promise<void> {
  const { clusterId, floorUrl, root, permission, gitAndGh, checkouts } = settings;

  return runClaimLoop({
    floor,
    clusterId,
    launcher: new LocalCliLauncher({ root, permission, gitAndGh, checkoutOf: (repoUrl) => checkouts[repoUrl] }),
    tags: ["kind:agent", `cluster:${clusterId}`],
    endedVisits: {
      failEnded: ({ visitId, token, reason }) => createVisitClient({ url: floorUrl, token: visitToken(token), visitId }).failEnded(reason),
    },
    ...timings,
    logName: "local-agents",
    sleep,
    running,
    onError,
  });
}
