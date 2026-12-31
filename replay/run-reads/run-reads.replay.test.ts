import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../blobs/floor.js";
import { runReadsTable } from "./run-reads-table.js";

describe.each(floorBackends)("the pages of the run list, on $name", (backend) => {
  const { table, read } = runReadsTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("run-reads.maude", import.meta.url), module: "RUN-READS-REPLAY", requests: ["listReadLeft", "listBadLimitLeft"] }, table, read);
});
