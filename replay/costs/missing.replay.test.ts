import { afterAll, beforeAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { storeHarnesses } from "../../packages/store/src/store-harness.fixtures.js";
import type { CostHarness } from "./missing-facts.js";
import { missingTable } from "./missing-table.js";

describe.each(storeHarnesses as CostHarness[])("the missing cost of a visit on $name", (harness) => {
  const { table, read } = missingTable(harness);

  beforeAll(harness.open);
  afterAll(harness.close);
  testModel({ checkFile: new URL("missing.maude", import.meta.url), module: "COSTS-MISSING-REPLAY", requests: ["reopenLeft", "settledReportLeft", "costCallLeft", "costReplayLeft", "costTwinLeft"] }, table, read);
});
