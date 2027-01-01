import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import type { Given } from "./starting-replay.js";
import { startingTable } from "./starting-table.js";

const CONFIG_REASON = "a replica keeps its configuration as the values it parsed, with no name for what is wrong with them";

describe("a replica of the api that serves on a database of the replay's own", () => {
  const { open, read, close, startReplica, finishMigrating, fillPool, endRequests, askReadyz } = startingTable();
  const start = (healthReplica: Given["healthReplica"], healthConfig: Given["healthConfig"]) => open({ healthReplica, healthConfig });

  afterAll(close);
  testModel(
    { checkFile: new URL("serving.maude", import.meta.url), module: "HEALTH-SERVING-REPLAY", leftOut: { facts: { healthConfig: CONFIG_REASON } } },
    { start, "health-replica-starts": startReplica, "health-migration-ends": finishMigrating, "health-requests-fill-pool": fillPool, "health-requests-end": endRequests, "health-readyz-asked": askReadyz },
    read,
  );
});
