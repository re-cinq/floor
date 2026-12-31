import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../blobs/floor.js";
import { reportsTable } from "./reports-table.js";

describe.each(floorBackends)("POST /events for a visit's report on $name", (backend) => {
  const { table, read } = reportsTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("reports.maude", import.meta.url), module: "EVENTS-REPORTS-REPLAY", requests: ["reportPostLeft"] }, table, read);
});
