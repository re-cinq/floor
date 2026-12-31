import { describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { holdingTable } from "./holding-table.js";

describe("the bodies a cluster reports, on memory", () => {
  const { table, read } = holdingTable();

  testModel({ checkFile: new URL("reported-holding.maude", import.meta.url), module: "DISTRIBUTION-HOLDINGS-REPLAY", requests: ["unknownBodyReportLeft"] }, table, read);
});
