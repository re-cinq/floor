import type { Deps } from "./deps.js";
import { buildLoop } from "./engine/loop.js";
import { buildServer } from "./server.js";

export interface RunningFloor {
  uri: string;
  stop: () => Promise<void>;
}

export interface FloorStart {
  deps: Deps;
  holder: string;
  host?: string;
}

export async function startFloor({ deps, holder, host = "0.0.0.0" }: FloorStart): Promise<RunningFloor> {
  const loop = buildLoop(deps, holder);
  const server = await buildServer(deps, () => loop.holdsLease(), host);

  await server.start();
  loop.start();

  return {
    uri: server.info.uri,
    stop: async () => {
      await loop.stop();
      await server.stop();
      await deps.notifier.close();
      await deps.databaseProbe.close();
    },
  };
}
