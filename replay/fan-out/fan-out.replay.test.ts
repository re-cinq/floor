import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { fanOutBackends } from "./fan-out-stores.js";
import { fanOutTable } from "./fan-out-table.js";

describe.each(fanOutBackends)("the branches and the join of a fan-out, on $name", (backend) => {
  afterAll(backend.close);

  describe("from a first round and from a retried one", () => {
    const { table, read } = fanOutTable(backend, { nearCeiling: false });

    testModel({ checkFile: new URL("walk.maude", import.meta.url), module: "FAN-OUT-REPLAY" }, table, read);
  });

  describe("near the ceiling of 200 visits", () => {
    const { table, read } = fanOutTable(backend, { nearCeiling: true });

    testModel({ checkFile: new URL("ceiling.maude", import.meta.url), module: "FAN-OUT-CEILING-REPLAY", forbiddenSteps: false }, table, read);
  });
});
