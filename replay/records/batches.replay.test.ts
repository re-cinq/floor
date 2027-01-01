import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../blobs/floor.js";
import { batchesTable } from "./batches-table.js";

describe.each(floorBackends)("the batches of records on $name", (backend) => {
  const { table, read } = batchesTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("batches.maude", import.meta.url), module: "RECORDS-BATCHES-REPLAY", requests: ["recordsPostLeft", "costBatchLeft"], leftOut: { facts: { startArrived: "every start holds it only so that no other start is made: it stands for a start somebody asks for, of which the floor keeps nothing" } } }, table, read);
});
