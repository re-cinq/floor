import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../blobs/floor.js";
import { registeringTable } from "./registering-table.js";

describe.each(floorBackends)("the tags a cluster registers, on $name", (backend) => {
  const { table, read } = registeringTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("registering.maude", import.meta.url), module: "DISTRIBUTION-REGISTERING-REPLAY", requests: ["clusterRemovalAsked"] }, table, read);
});
