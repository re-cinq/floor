import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "./floor.js";
import { seedingTable } from "./seeding-table.js";

describe.each(floorBackends)("the starts of a line with files on $name", (backend) => {
  const { table, read } = seedingTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("seeding.maude", import.meta.url), module: "BLOBS-SEEDING-REPLAY", requests: ["bagStartLeft", "blobUploadLeft"] }, table, read);
});
