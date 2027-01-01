import { afterAll, beforeAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { storeHarnesses } from "../../packages/store/src/store-harness.fixtures.js";
import { ceilingJudgedTable } from "./ceiling-judged-table.js";
import { LEFT_OUT, type Harness } from "./world.js";

const SAME_REPORT = "the same report as two-hundredth-visit-reports, which this replay makes; ceiling.replay.test.ts compares this rule";
const leftOut = { ...LEFT_OUT, rules: { "second-reports-success": SAME_REPORT, "second-reports-failed": "ceiling.replay.test.ts compares this rule, from the same run without the note of its ceiling" } };

describe.each(storeHarnesses as Harness[])("the report on the 200th visit of a run, on $name", (harness) => {
  const { table, read } = ceilingJudgedTable(harness);

  beforeAll(harness.open);
  afterAll(harness.close);
  testModel({ checkFile: new URL("ceiling-judged.maude", import.meta.url), module: "RUNS-CEILING-JUDGED-REPLAY", requests: ["visit", "unattendedVisits"], leftOut }, table, read);
});
