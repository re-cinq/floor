// What `npx floor-studio` runs: the studio with its embedded floor and local agents, started together and stopped together.
import { enforceVendorKeys, LOCAL_CLI_LAUNCHER_NAME, launcherNameFor } from "@floor/agent-runner";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { freeLoopbackPort } from "../shell/loopback-server.js";
import type { Launchers } from "./agent-launcher-types.js";
import { startEmbeddedAgents, type EmbeddedAgentsOptions } from "./embedded-agents.js";
import { startEmbeddedFloor } from "./embedded-floor.js";
import { floorEnvFor, saveFloorEnv, type FloorEnv } from "./floor-env.js";
import { STORE_FOLDER } from "./store-folder.js";
import { startStudio, type Studio, type StudioOptions } from "./start-studio.js";

const TOKEN_BYTES = 32;
const LOCAL_AGENT_TIMINGS = { idleMs: 250, maxIdleMs: 250 };

export interface RunStudioOptions extends StudioOptions {
  /** The port of the embedded floor; 0 or none keeps the one in floor.env, a free one the first time. */
  floorPort?: number;
  /** The launchers of the local agents by model family, such as `gemini`, beside the built-in `claude` and `codex`. */
  launchers?: Launchers;
  /** How long the local agents rest after a claim that found nothing; none is a quarter second, the floor being in this process. */
  agentTimings?: EmbeddedAgentsOptions["timings"];
  /** Told what the floor or the agents could not do, such as a floor they cannot reach. */
  onWarning?: (message: string) => void;
}

export interface RunningStudio {
  /** `ws://127.0.0.1:<port>`, the token not in it. */
  url: string;
  token: string;
  /** The embedded floor's url and the service token that opens it. */
  floor: { url: string; token: string };
  /** The floor.env the studio keeps for your own stations' workers. */
  floorEnvFile: string;
  /** How many pages are connected to the studio now. */
  pageCount(): number;
  /** Stops the studio, the local agents and the floor. */
  close(): Promise<void>;
}

/** The rest the local agents take after an empty claim: the one given, a quarter second when none is. */
export function localAgentTimingsOf(given: RunStudioOptions["agentTimings"]): NonNullable<RunStudioOptions["agentTimings"]> {
  return given ?? LOCAL_AGENT_TIMINGS;
}

/** Starts the studio, the embedded floor and the local agents on `options.dir`; closes what it started when a later part fails. */
export async function runStudio(options: RunStudioOptions): Promise<RunningStudio> {
  const { floorPort, launchers = {}, agentTimings, onWarning, ...studioOptions } = options;
  enforceVendorKeys(launchers);
  const studio = await startStudio({ ...studioOptions, launcherNameFor: launcherNamesOf(launchers) });
  const floorEnv = await floorEnvFor(options.dir, { port: floorPort || undefined, freePort: freeLoopbackPort }).catch(closing(studio));
  const floor = await startedEmbeddedFloor({ dir: options.dir, floorEnv, studio, launchers, agentTimings: localAgentTimingsOf(agentTimings), onWarning }).catch(closing(studio));

  await saveFloorEnv(floorEnv).catch(closing(studio, floor));
  await studio.serveFloor({ url: floor.url, token: floorEnv.token, onWarning }).catch(closing(studio, floor));

  return {
    url: studio.url,
    token: studio.token,
    floor: { url: floor.url, token: floorEnv.token },
    floorEnvFile: floorEnv.file,
    pageCount: () => studio.pageCount(),
    close: async () => void (await Promise.all([studio.close(), floor.close()])),
  };
}

/** The names shown are the ones the agents' registry routes to: a vendor's own launcher, else the local CLI. */
function launcherNamesOf(byVendor: Launchers): (model: string | undefined) => string {
  return (model) => launcherNameFor(byVendor, model ?? "", LOCAL_CLI_LAUNCHER_NAME);
}

interface StartedFloor {
  url: string;
  close(): Promise<void>;
}

interface FloorStart {
  dir: string;
  floorEnv: FloorEnv;
  studio: Studio;
  launchers: Launchers;
  agentTimings: EmbeddedAgentsOptions["timings"];
  onWarning: RunStudioOptions["onWarning"];
}

async function startedEmbeddedFloor({ dir, floorEnv, studio, launchers, agentTimings, onWarning }: FloorStart): Promise<StartedFloor> {
  const stateFolder = join(dir, STORE_FOLDER);
  const floor = await startEmbeddedFloor({ stateFolder, port: floorEnv.port, serviceToken: floorEnv.token, visitTokenSecret: randomBytes(TOKEN_BYTES).toString("hex"), onWarning });
  const agents = startEmbeddedAgents({ floorUrl: floor.url, serviceToken: floorEnv.token, root: join(stateFolder, "agents"), permission: "acceptEdits", gitAndGh: false, checkouts: {}, picksOfRun: studio.picksOfRun, launchers, onWarning, timings: agentTimings });

  return { url: floor.url, close: async () => { await agents.stop(); await floor.stop(); } };
}

/** A rejection handler that closes the servers already started, then rethrows the failure. */
export function closing(...servers: { close(): Promise<void> }[]): (cause: Error) => Promise<never> {
  return async (cause) => {
    await Promise.all(servers.map((server) => server.close()));
    throw cause;
  };
}
