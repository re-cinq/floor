import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../blobs/floor.js";
import { archivedStartsTable } from "./archived-starts-table.js";

afterAll(() => Promise.all(floorBackends.map((backend) => backend.close())));

describe.each(floorBackends)("the starts around an archived line on $name", (backend) => {
  const { table, read } = archivedStartsTable(backend);

  testModel({ checkFile: new URL("archived-starts.maude", import.meta.url), module: "ASSEMBLY-LINES-ARCHIVED-STARTS-REPLAY", requests: ["lineStartOffer", "lineDraft"] }, table, read);
});
