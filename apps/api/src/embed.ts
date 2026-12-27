// The library entry for a process that runs the floor inside itself on memory stores; dist/index.js is the process entry and runs on import.
import { DEFAULT_POLL_MS, DEFAULT_REAP_MS, DEFAULT_SWEEP_MS, FLOOR_LEASE_KEY, type Config } from "./config.js";
import { memoryDeps } from "./deps.js";
import { loadGatewayKeys } from "./gateway-keys.js";
import { startFloor, type RunningFloor } from "./start-floor.js";
import type { MemoryStores } from "@floor/store";

export type { RunningFloor };

const LOOPBACK_HOST = "127.0.0.1";

export interface MemoryFloorOptions {
  port: number;
  serviceToken: string;
  visitTokenSecret: string;
  holder: string;
  /** Milliseconds between two passes of the engine; left out, the floor's own 500. */
  pollMs?: number;
}

export function startMemoryFloor(stores: MemoryStores, options: MemoryFloorOptions): Promise<RunningFloor> {
  return startFloor({ deps: memoryDeps(stores, memoryConfig(options)), holder: options.holder, host: LOOPBACK_HOST });
}

/** The config of a floor on memory stores: the floor's own defaults, with the engine's poll as given. */
export function memoryConfig({ port, serviceToken, visitTokenSecret, pollMs = DEFAULT_POLL_MS }: MemoryFloorOptions): Config {
  return {
    port,
    databaseUrl: "memory",
    serviceToken,
    visitTokenSecret,
    baseUrl: `http://${LOOPBACK_HOST}:${port}`,
    leaseKey: FLOOR_LEASE_KEY,
    pollMs,
    sweepMs: DEFAULT_SWEEP_MS,
    reapMs: DEFAULT_REAP_MS,
    gatewayKeys: loadGatewayKeys({}),
  };
}
