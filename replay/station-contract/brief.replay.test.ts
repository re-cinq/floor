import { afterAll, beforeAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { storeHarnesses } from "../../packages/store/src/store-harness.fixtures.js";
import { briefTable } from "./brief-table.js";
import type { BriefHarness } from "./brief-replay.js";

describe.each(storeHarnesses as BriefHarness[])("the brief of a branch asked after another branch reported, on $name", (harness) => {
  const { table, read } = briefTable(harness);

  beforeAll(harness.open);
  afterAll(harness.close);
  testModel({ checkFile: new URL("brief.maude", import.meta.url), module: "STATION-CONTRACT-BRIEF-REPLAY" }, table, read);
});
