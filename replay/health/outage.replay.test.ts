import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import type { Given } from "./starting-replay.js";
import { startingTable } from "./starting-table.js";

const CONFIG_REASON = "a replica keeps its configuration as the values it parsed, with no name for what is wrong with them";

describe("a replica of the api that serves while its database goes away and comes back", () => {
  const { open, read, close, dropDatabase, returnDatabase, askReadyz } = startingTable();
  const start = (healthSchema: Given["healthSchema"], healthOutageLeft: Given["healthOutageLeft"], healthReplica: Given["healthReplica"], healthConfig: Given["healthConfig"]) => open({ healthSchema, healthOutageLeft, healthReplica, healthConfig });

  afterAll(close);
  testModel(
    { checkFile: new URL("outage.maude", import.meta.url), module: "HEALTH-OUTAGE-REPLAY", leftOut: { facts: { healthConfig: CONFIG_REASON } } },
    { start, "health-database-drops": dropDatabase, "health-database-returns": returnDatabase, "health-readyz-asked": askReadyz },
    read,
  );
});
