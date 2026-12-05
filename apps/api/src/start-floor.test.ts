import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryStores } from "@floor/store";
import type { Config } from "./config.js";
import { memoryDeps } from "./deps.js";
import { loadGatewayKeys } from "./gateway-keys.js";
import { listenOutcome, LOCAL_HOST as HOST, occupiedPort, releaseSquatters, vacantPort } from "./port-fixtures.js";
import { startFloor } from "./start-floor.js";

const LOOP_TICKS_TO_WAIT = 10;

function configOn(port: number): Config {
  return {
    port,
    databaseUrl: "memory",
    serviceToken: "test-service-token",
    visitTokenSecret: "test-visit-token-secret",
    baseUrl: `http://${HOST}:${port}`,
    leaseKey: 0x74657374n,
    pollMs: 10,
    sweepMs: 0,
    reapMs: 0,
    gatewayKeys: loadGatewayKeys({}),
  };
}

async function loopIsRunning(uri: string): Promise<boolean> {
  const response = await fetch(`${uri}/version`, { signal: AbortSignal.timeout(2000) });
  const version = (await response.json()) as { runsLoop: boolean };

  return version.runsLoop;
}

describe("startFloor", () => {
  afterEach(releaseSquatters);

  it("rejects with EADDRINUSE and leaves the lease untaken when the port is taken", async () => {
    const stores = createMemoryStores();
    const config = configOn(await occupiedPort());
    const deps = memoryDeps(stores, config);

    const code = await startFloor({ deps, holder: "floor-test", host: HOST }).then(
      () => null,
      (error: NodeJS.ErrnoException) => error.code,
    );
    await new Promise((resolve) => setTimeout(resolve, LOOP_TICKS_TO_WAIT * config.pollMs));
    const lease = await stores.acquireLease();

    expect({ code, leaseUntaken: lease !== null }).toEqual({ code: "EADDRINUSE", leaseUntaken: true });
  });

  it("frees the port and the lease after stop of a floor that runs the loop", async () => {
    const port = await vacantPort();
    const stores = createMemoryStores();
    const floor = await startFloor({ deps: memoryDeps(stores, configOn(port)), holder: "floor-test", host: HOST });
    await vi.waitUntil(() => loopIsRunning(floor.uri));

    await floor.stop();
    const listening = await listenOutcome(port);
    const lease = await stores.acquireLease();

    expect({ listening, leaseFree: lease !== null }).toEqual({ listening: "listening", leaseFree: true });
  });
});
