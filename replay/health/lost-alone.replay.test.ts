import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import type { Given } from "./starting-replay.js";
import { startingTable } from "./starting-table.js";

const CONFIG_REASON = "a replica keeps its configuration as the values it parsed, with no name for what is wrong with them";

describe("one replica of the api that loses its database while it starts", () => {
  const { open, read, close, startReplica, finishMigrating, dropDatabase, loseDatabase, returnDatabase } = startingTable();
  const start = (healthOutageLeft: Given["healthOutageLeft"], healthReplica: Given["healthReplica"], healthConfig: Given["healthConfig"]) => open({ healthOutageLeft, healthReplica, healthConfig });

  afterAll(close);
  testModel(
    { checkFile: new URL("lost-alone.maude", import.meta.url), module: "HEALTH-LOST-ALONE-REPLAY", leftOut: { facts: { healthConfig: CONFIG_REASON } } },
    { start, "health-replica-starts": startReplica, "health-migration-ends": finishMigrating, "health-database-drops": dropDatabase, "health-start-loses-database": loseDatabase, "health-database-returns": returnDatabase, "health-replica-exits-without-database": startReplica },
    read,
  );
});
