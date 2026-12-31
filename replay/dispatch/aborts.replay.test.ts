import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../blobs/floor.js";
import { abortsTable } from "./aborts-table.js";

describe.each(floorBackends)("the aborts of a dispatch on $name", (backend) => {
  const { table, read } = abortsTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("aborts.maude", import.meta.url), module: "DISPATCH-ABORTS-REPLAY" }, table, read);
});
