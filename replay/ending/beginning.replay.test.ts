import { afterAll, beforeAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { storeHarnesses } from "../../packages/store/src/store-harness.fixtures.js";
import { beginningTable } from "./beginning-table.js";
import { LEFT_OUT, type Harness } from "./world.js";

describe.each(storeHarnesses as Harness[])("a start of the line of one node, beside a start that walks, on $name", (harness) => {
  const { table, read } = beginningTable(harness);

  beforeAll(harness.open);
  afterAll(harness.close);
  testModel({ checkFile: new URL("beginning.maude", import.meta.url), module: "RUNS-BEGINNING-REPLAY", requests: ["oneNodeStart", "startArrived"], leftOut: LEFT_OUT }, table, read);
});
