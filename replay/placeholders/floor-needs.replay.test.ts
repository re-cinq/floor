import { afterAll, beforeAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { storeHarnesses } from "../../packages/store/src/store-harness.fixtures.js";
import type { Harness } from "../ending/world.js";
import { floorNeedsTable } from "./floor-needs-table.js";

describe.each(storeHarnesses as Harness[])("a node that requires what the floor fills, on $name", (harness) => {
  beforeAll(harness.open);
  afterAll(harness.close);

  describe.each(["previous_error", "previous_failures"])('"%s"', (need) => {
    const { table, read } = floorNeedsTable(harness, need);

    testModel({ checkFile: new URL("floor-needs.maude", import.meta.url), module: "PLACEHOLDERS-FLOOR-NEEDS-REPLAY", requests: ["nodeDue"], leftOut: { facts: { unattendedVisits: "no store keeps this count of a walk, which derives it from the visits each time it is asked; ../fan-out/fan-out.replay.test.ts replays runs near the ceiling of 200 that it feeds" } } }, table, read);
  });
});
