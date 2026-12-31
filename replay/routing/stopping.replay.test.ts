import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { storeBackends } from "./stopping-stores.js";
import { stoppingTable } from "./stopping-table.js";

describe.each(storeBackends)("what a stop leaves in the queue on $name", (backend) => {
  const { table, read } = stoppingTable(backend);
  const model = { checkFile: new URL("stopping.maude", import.meta.url), module: "ROUTING-STOPPING-REPLAY", requests: ["routingExtraLeft", "routingReportLeft"] };

  afterAll(backend.close);
  testModel(model, table, read);
});
