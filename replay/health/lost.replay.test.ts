import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import type { Given } from "./starting-replay.js";
import { startingTable } from "./starting-table.js";

const CONFIG_REASON = "a replica keeps its configuration as the values it parsed, with no name for what is wrong with them";

describe("two replicas of the api that lose their database in the middle of their start", () => {
  const { open, read, close, finishMigrating, takeLock, dropDatabase, loseDatabase, returnDatabase } = startingTable();
  const start = (healthOutageLeft: Given["healthOutageLeft"], healthReplica: Given["healthReplica"], healthConfig: Given["healthConfig"]) => open({ healthOutageLeft, healthReplica, healthConfig });

  afterAll(close);
  testModel(
    { checkFile: new URL("lost.maude", import.meta.url), module: "HEALTH-LOST-REPLAY", leftOut: { facts: { healthConfig: CONFIG_REASON } } },
    { start, "health-migration-ends": finishMigrating, "health-waiting-replica-takes-lock": takeLock, "health-database-drops": dropDatabase, "health-start-loses-database": loseDatabase, "health-database-returns": returnDatabase },
    read,
  );
});
