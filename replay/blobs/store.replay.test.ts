import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "./floor.js";
import { storeTable } from "./store-table.js";

describe.each(floorBackends)("the blob routes on $name", (backend) => {
  const { table, read } = storeTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("store.maude", import.meta.url), module: "BLOBS-STORE-REPLAY", requests: ["blobUploadLeft", "blobReadLeft", "blobNameLeft"] }, table, read);
});
