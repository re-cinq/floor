import { afterAll, beforeAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { storeHarnesses } from "../../packages/store/src/store-harness.fixtures.js";
import { briefTable } from "./brief-table.js";
import type { BriefHarness } from "./brief-replay.js";

const leftOut = {
  facts: { startArrived: "the check file puts it there only so that no run is begun, and no store keeps a list of the starts that arrived" },
};

describe.each(storeHarnesses as BriefHarness[])("the brief of a branch asked after another branch reported, on $name", (harness) => {
  const { table, read } = briefTable(harness);

  beforeAll(harness.open);
  afterAll(harness.close);
  testModel({ checkFile: new URL("brief.maude", import.meta.url), module: "STATION-CONTRACT-BRIEF-REPLAY", leftOut }, table, read);
});
