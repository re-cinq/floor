// The library entry for a process that runs the floor inside itself on memory stores; dist/index.js is the process entry and runs on import.
import { DEFAULT_POLL_MS, DEFAULT_REAP_MS, DEFAULT_SWEEP_MS, FLOOR_LEASE_KEY, type Config } from "./config.js";
import { memoryDeps } from "./deps.js";
import { loadGatewayKeys } from "./gateway-keys.js";
import { startFloor, type RunningFloor } from "./start-floor.js";
import type { MemoryStores } from "@floor/store";

export type { RunningFloor };

const DEFAULT_HOST = "127.0.0.1";

export interface MemoryFloorOptions {
  port: number;
  serviceToken: string;
  visitTokenSecret: string;
  holder: string;
  host?: string;
}

export function startMemoryFloor(stores: MemoryStores, options: MemoryFloorOptions): Promise<RunningFloor> {
  const { holder, host = DEFAULT_HOST } = options;

  return startFloor({ deps: memoryDeps(stores, memoryConfig(options, host)), holder, host });
}

function memoryConfig({ port, serviceToken, visitTokenSecret }: MemoryFloorOptions, host: string): Config {
  return {
    port,
    databaseUrl: "memory",
    serviceToken,
    visitTokenSecret,
    baseUrl: `http://${host}:${port}`,
    leaseKey: FLOOR_LEASE_KEY,
    pollMs: DEFAULT_POLL_MS,
    sweepMs: DEFAULT_SWEEP_MS,
    reapMs: DEFAULT_REAP_MS,
    gatewayKeys: loadGatewayKeys({}),
  };
}
