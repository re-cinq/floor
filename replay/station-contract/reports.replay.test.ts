import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../blobs/floor.js";
import { reportsTable } from "./reports-table.js";

describe.each(floorBackends)("the outcomes a posted report may carry, on $name", (backend) => {
  const { table, read, close } = reportsTable(backend);

  afterAll(close);
  testModel({ checkFile: new URL("reports.maude", import.meta.url), module: "STATION-CONTRACT-REPLAY", forbiddenSteps: false }, table, read);
});
