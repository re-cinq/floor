import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { fanOutBackends } from "./fan-out-stores.js";
import { fanOutTable } from "./fan-out-table.js";

const unattendedVisits = "the floor counts unattended visits from the visits each time it walks and stores no such count";
const triedBySmallStarts = "each try would bring back a run of some 200 visits, and the starts of walk.maude, replayed here too, try the forbidden calls of this rule";
const CEILING_RULES = [
  "fan-out-source-lists-two-entries",
  "fan-out-source-lists-three-entries",
  "fan-out-source-lists-nothing",
  "fan-out-source-reports-failed",
  "fan-out-source-reports-without-list",
  "fan-out-branch-reports-success",
  "fan-out-branch-reports-failed",
  "person-cancels-run",
];
const ceilingLeftOut = {
  facts: { unattendedVisits },
  forbiddenCalls: Object.fromEntries(CEILING_RULES.map((rule) => [rule, triedBySmallStarts])),
};
const walkLeftOut = {
  facts: { unattendedVisits, edgeTaken: "the floor counts the times an edge was taken from the visits each time it walks and stores no such count" },
};

describe.each(fanOutBackends)("the branches and the join of a fan-out, on $name", (backend) => {
  afterAll(backend.close);

  describe("from a first round and from a retried one", () => {
    const { table, read } = fanOutTable(backend, { nearCeiling: false });

    testModel({ checkFile: new URL("walk.maude", import.meta.url), module: "FAN-OUT-REPLAY", leftOut: walkLeftOut }, table, read);
  });

  describe("near the ceiling of 200 visits", () => {
    const { table, read } = fanOutTable(backend, { nearCeiling: true });

    testModel({ checkFile: new URL("ceiling.maude", import.meta.url), module: "FAN-OUT-CEILING-REPLAY", leftOut: ceilingLeftOut }, table, read);
  });
});
