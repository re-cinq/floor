// Process entry of the local agents: the claim loop on the host, no health server.
import { createFloorClient, serviceToken } from "@re-cinq/floor-client";
import { runLocalAgents } from "./local-agents.js";
import { localAgentsSettingsFrom } from "./local-agents-settings.js";
import { loopTimingsFrom } from "./loop-timings.js";
import { createStoppable } from "./stoppable.js";

async function main(): Promise<void> {
  const settings = localAgentsSettingsFrom(process.env, process.cwd());
  const floor = createFloorClient({ url: settings.floorUrl, token: serviceToken(settings.token) });
  const { running, sleep, stop } = createStoppable();

  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  await runLocalAgents({ floor, settings, timings: loopTimingsFrom(process.env), sleep, running, onError });

  console.log("[local-agents] stopped");
}

function onError(error: unknown): void {
  console.error("[local-agents] the floor could not be reached; trying again:", error instanceof Error ? error.message : error);
}

main().catch((err) => {
  console.error("[local-agents] fatal:", err);
  process.exit(1);
});
