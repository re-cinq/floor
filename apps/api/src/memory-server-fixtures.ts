import type { Server } from "@hapi/hapi";
import { afterEach, beforeEach } from "vitest";
import { createMemoryStores } from "@floor/store";
import { memoryDeps, type Deps } from "./deps.js";
import { memoryConfig } from "./embed.js";
import { buildServer } from "./server.js";
import { SERVICE_TOKEN, VISIT_TOKEN_SECRET } from "./test-server.js";

export interface MemoryFloor {
  server: () => Server;
  deps: () => Deps;
}

/** A floor on the in-memory stores for each test. */
export function setupMemoryServer(): MemoryFloor {
  let deps: Deps;
  let server: Server;

  beforeEach(async () => {
    deps = memoryDeps(createMemoryStores(), memoryConfig({ port: 0, serviceToken: SERVICE_TOKEN, visitTokenSecret: VISIT_TOKEN_SECRET, holder: "memory-floor" }));
    server = await buildServer(deps, () => false);
  });
  afterEach(() => server.stop());

  return { server: () => server, deps: () => deps };
}
