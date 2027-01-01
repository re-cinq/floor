import { afterAll, beforeAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { storeHarnesses } from "../../packages/store/src/store-harness.fixtures.js";
import { ceilingTable } from "./ceiling-table.js";
import { LEFT_OUT, type Harness } from "./world.js";

describe.each(storeHarnesses as Harness[])("a run whose 200th visit is open at the second station, on $name", (harness) => {
  const { table, read } = ceilingTable(harness);

  beforeAll(harness.open);
  afterAll(harness.close);
  testModel({ checkFile: new URL("ceiling.maude", import.meta.url), module: "RUNS-CEILING-REPLAY", requests: ["visit", "unattendedVisits"], leftOut: LEFT_OUT }, table, read);
});
