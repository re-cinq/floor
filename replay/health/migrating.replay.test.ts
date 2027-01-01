import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import type { Given } from "./starting-replay.js";
import { startingTable } from "./starting-table.js";

const CONFIG_REASON = "a replica keeps its configuration as the values it parsed, with no name for what is wrong with them";

describe("replicas of a build of the api with a migration that fails", () => {
  const { open, read, close, startReplica, finishMigrating, takeLock } = startingTable();
  const start = (healthSchema: Given["healthSchema"], healthReplica: Given["healthReplica"], healthConfig: Given["healthConfig"], healthBadMigration: Given["healthBadMigration"]) => open({ healthSchema, healthReplica, healthConfig, healthBadMigration });

  afterAll(close);
  testModel(
    { checkFile: new URL("migrating.maude", import.meta.url), module: "HEALTH-MIGRATING-REPLAY", leftOut: { facts: { healthConfig: CONFIG_REASON }, rules: { "health-readyz-asked": "./serving.replay.test.ts asks GET /readyz of a replica that serves; asked here as well it would only multiply the states of the starts" } } },
    { start, "health-replica-starts": startReplica, "health-waiting-replica-takes-lock": takeLock, "health-migration-fails": finishMigrating },
    read,
  );
});
