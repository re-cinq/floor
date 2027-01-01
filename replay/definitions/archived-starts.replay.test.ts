import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../blobs/floor.js";
import { archivedStartsTable } from "./archived-starts-table.js";

const leftOut = {
  facts: { latestAtStart: "the run store keeps only the version a run executes, compared as runVersion, and nothing records which one a start with no lineHash would have run" },
};

afterAll(() => Promise.all(floorBackends.map((backend) => backend.close())));

describe.each(floorBackends)("the starts around an archived line on $name", (backend) => {
  const { table, read } = archivedStartsTable(backend);

  testModel({ checkFile: new URL("archived-starts.maude", import.meta.url), module: "ASSEMBLY-LINES-ARCHIVED-STARTS-REPLAY", requests: ["lineStartOffer", "lineDraft"], leftOut }, table, read);
});
