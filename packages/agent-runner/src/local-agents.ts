// The local agents entry: the claim loop beside a LocalCliLauncher, so agent stations run on the host with no cluster; the loop ending, or rejecting, stops the agents in flight.
import { createVisitClient, visitToken, type FloorClient } from "@re-cinq/floor-client";
import { runClaimLoop, type ClaimLoopDeps } from "./claim-loop.js";
import type { LocalAgentsSettings } from "./local-agents-settings.js";
import { LaunchersByVendor, type LaunchersByVendorOptions } from "./launchers-by-vendor.js";
import { LocalCliLauncher, type LocalCliLauncherOptions } from "./local-cli-launcher.js";

export interface LocalAgentsDeps {
  floor: FloorClient;
  settings: LocalAgentsSettings;
  timings?: Pick<ClaimLoopDeps, "idleMs" | "maxIdleMs" | "endedGraceMs" | "endedCheckMs">;
  sleep: ClaimLoopDeps["sleep"];
  running?: ClaimLoopDeps["running"];
  onError?: ClaimLoopDeps["onError"];
  picksOfRun?: LocalCliLauncherOptions["picksOfRun"];
  launchers?: LaunchersByVendorOptions["byVendor"];
}

export async function runLocalAgents({ floor, settings, timings, sleep, running, onError, picksOfRun, launchers }: LocalAgentsDeps): Promise<void> {
  const { clusterId, floorUrl, root, permission, gitAndGh, checkouts } = settings;
  const localCli = new LocalCliLauncher({ root, permission, gitAndGh, checkoutOf: (repoUrl) => checkouts[repoUrl], picksOfRun });
  const launcher = new LaunchersByVendor({ byVendor: launchers ?? {}, fallback: localCli });

  try {
    await runClaimLoop({
      floor,
      clusterId,
      launcher,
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
  } finally {
    await localCli.stop();
  }
}
