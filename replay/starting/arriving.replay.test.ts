import { afterAll, beforeAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { storeHarnesses } from "../../packages/store/src/store-harness.fixtures.js";
import { LEFT_OUT, type Harness } from "../ending/world.js";
import { arrivingTable } from "./arriving-table.js";

const leftOut = { ...LEFT_OUT, forbiddenCalls: { "start-arrives-for-subject": "a further start can always arrive and is queued; the model holds one arrived start at a time by its own bookkeeping" } };

describe.each(storeHarnesses as Harness[])("a start that arrives and is handled later, on $name", (harness) => {
  const { table, read } = arrivingTable(harness);

  beforeAll(harness.open);
  afterAll(harness.close);
  testModel({ checkFile: new URL("arriving.maude", import.meta.url), module: "RUNS-ARRIVING-REPLAY", leftOut }, table, read);
});
