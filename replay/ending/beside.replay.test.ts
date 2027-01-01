import { afterAll, beforeAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { storeHarnesses } from "../../packages/store/src/store-harness.fixtures.js";
import { besideTable } from "./beside-table.js";
import { LEFT_OUT, type Harness } from "./world.js";

const leftOut = {
  facts: { ...LEFT_OUT.facts, walkHeld: "the floor keeps no node that a walk waits to open: it works the next node out of the visits once the open one reports, and the visit it then opens is compared here", edgeTaken: "the floor counts the times an edge was taken from the visits each time it walks and stores no such count" },
  rules: { "next-node-cannot-open": "the run waits at its second station with the draft produced, so that node cannot be refused; replay/security/git-credential compares the step" },
};

describe.each(storeHarnesses as Harness[])("a start by hand beside an open visit, on $name", (harness) => {
  const { table, read } = besideTable(harness);

  beforeAll(harness.open);
  afterAll(harness.close);
  testModel({ checkFile: new URL("beside.maude", import.meta.url), module: "RUNS-BESIDE-REPLAY", requests: ["handBesideLeft"], leftOut }, table, read);
});
