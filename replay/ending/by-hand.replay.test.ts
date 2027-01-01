import { afterAll, beforeAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { storeHarnesses } from "../../packages/store/src/store-harness.fixtures.js";
import { byHandTable } from "./by-hand-table.js";
import { LEFT_OUT, type Harness } from "./world.js";

describe.each(storeHarnesses as Harness[])("a start by hand at the exit, beside one at a station, on $name", (harness) => {
  const { table, read } = byHandTable(harness);

  beforeAll(harness.open);
  afterAll(harness.close);
  testModel({ checkFile: new URL("by-hand.maude", import.meta.url), module: "RUNS-BY-HAND-REPLAY", requests: ["handAtExitLeft", "reopenLeft"], leftOut: LEFT_OUT }, table, read);
});
