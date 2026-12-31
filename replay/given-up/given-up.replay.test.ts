import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "./given-up-floor.js";
import { givenUpTable } from "./given-up-table.js";

describe.each(floorBackends)("a visit nobody can start, on $name", (backend) => {
  const { table, read } = givenUpTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("given-up.maude", import.meta.url), module: "GIVEN-UP-REPLAY", requests: ["sweepFailBackLeft"] }, table, read);
});
