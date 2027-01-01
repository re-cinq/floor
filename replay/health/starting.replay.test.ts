import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import type { Given } from "./starting-replay.js";
import { startingTable } from "./starting-table.js";

const CONFIG_REASON = "a replica keeps its configuration as the values it parsed, with no name for what is wrong with them";

describe("replicas of the api that start on a database of the replay's own", () => {
  const { open, read, close, startReplica, finishMigrating, returnDatabase } = startingTable();
  const start = (healthDatabase: Given["healthDatabase"], healthReplica: Given["healthReplica"], healthConfig: Given["healthConfig"]) => open({ healthDatabase, healthReplica, healthConfig });

  afterAll(close);
  testModel(
    { checkFile: new URL("starting.maude", import.meta.url), module: "HEALTH-STARTING-REPLAY", leftOut: { facts: { healthConfig: CONFIG_REASON }, rules: { "health-readyz-asked": "./serving.replay.test.ts asks GET /readyz of a replica that serves; asked here as well it would only multiply the states of the starts" } } },
    { start, "health-replica-starts": startReplica, "health-migration-ends": finishMigrating, "health-database-returns": returnDatabase, "health-replica-refuses-provider": startReplica, "health-replica-refuses-key": startReplica, "health-replica-refuses-setting": startReplica, "health-replica-exits-without-database": startReplica },
    read,
  );
});
