import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { fanOutBackends } from "./fan-out-stores.js";
import { fanOutTable } from "./fan-out-table.js";

const unattendedVisits = "the floor counts unattended visits from the visits each time it walks and stores no such count";
const ceilingLeftOut = {
  facts: { unattendedVisits },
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
