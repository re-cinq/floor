// Runs the local agents beside the embedded floor: the claim loop that starts agent stations on the host.
import { createStoppable, runLocalAgents } from "@floor/agent-runner";
import { createFloorClient, serviceToken } from "@re-cinq/floor-client";
import type { Launchers } from "./agent-launcher-types.js";

// The picks of one run: the private agent-runner's shape (declared again here, since published types may not name it) plus the checkouts Studio remembers for a restart.
export interface RunPicks {
  root: string;
  permission: "acceptEdits" | "bypass";
  gitAndGh: boolean;
  checkoutOf: (repoUrl: string) => string | undefined;
  /** The folders checkoutOf answers from, by repo url. */
  checkouts: Record<string, string>;
  /** The one visit of the run its owner answers itself, so no agent runs for it. */
  answeredHere?: { nodeId: string; iteration: number };
}

export interface EmbeddedAgentsOptions {
  floorUrl: string;
  serviceToken: string;
  root: string;
  permission: "acceptEdits" | "bypass";
  gitAndGh: boolean;
  checkouts: Record<string, string>;
  picksOfRun?: (runId: string) => Omit<RunPicks, "checkouts"> | undefined;
  launchers?: Launchers;
  onWarning?: (message: string) => void;
  timings?: { idleMs?: number; maxIdleMs?: number };
}

export function startEmbeddedAgents(options: EmbeddedAgentsOptions): { stop: () => Promise<void> } {
  const { floorUrl, root, permission, gitAndGh, checkouts, picksOfRun, launchers, onWarning, timings } = options;
  const floor = createFloorClient({ url: floorUrl, token: serviceToken(options.serviceToken) });
  const { running, sleep, stop } = createStoppable();
  const settings = { floorUrl, token: options.serviceToken, clusterId: "local", root, permission, gitAndGh, checkouts };
  const loop = runLocalAgents({
    floor,
    settings,
    picksOfRun,
    launchers,
    timings,
    sleep,
    running,
    onError: (error) => onWarning?.(`The local agents could not reach the floor: ${(error as Error).message}`),
  });

  return {
    stop: () => {
      stop();

      return loop;
    },
  };
}
