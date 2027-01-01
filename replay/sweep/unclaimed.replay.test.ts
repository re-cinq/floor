import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { NO_ARRIVED_START } from "../agent-pods/reasons.js";
import { floorBackends } from "../blobs/floor.js";
import { unclaimedTable } from "./unclaimed-table.js";

const leftOut = {
  facts: { startArrived: NO_ARRIVED_START },
};

describe.each(floorBackends)("a dispatch past its queue wait, on $name", (backend) => {
  const { table, read } = unclaimedTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("unclaimed.maude", import.meta.url), module: "SWEEP-UNCLAIMED-REPLAY", requests: ["routingExtraLeft", "sweepFailBackLeft"], leftOut }, table, read);
});
