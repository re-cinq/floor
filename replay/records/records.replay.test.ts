import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../blobs/floor.js";
import { recordsTable } from "./records-table.js";

describe.each(floorBackends)("the read of records with a limit of 0, on $name", (backend) => {
  const { table, read } = recordsTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("records.maude", import.meta.url), module: "RECORDS-REPLAY", requests: ["recordsZeroLimitLeft"] }, table, read);
});
