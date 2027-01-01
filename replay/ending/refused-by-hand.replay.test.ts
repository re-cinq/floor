import { afterAll, beforeAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { storeHarnesses } from "../../packages/store/src/store-harness.fixtures.js";
import { refusedByHandTable } from "./refused-by-hand-table.js";
import { LEFT_OUT, type Harness } from "./world.js";

describe.each(storeHarnesses as Harness[])("a start by hand under the dispatcher on a run that waits for a person, on $name", (harness) => {
  const { table, read } = refusedByHandTable(harness);

  beforeAll(harness.open);
  afterAll(harness.close);
  testModel({ checkFile: new URL("refused-by-hand.maude", import.meta.url), module: "ROUTING-REFUSED-BY-HAND-REPLAY", requests: ["routingHandLeft"], leftOut: LEFT_OUT }, table, read);
});
