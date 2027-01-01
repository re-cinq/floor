import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { olderPutsTable, ownPutsTable } from "./puts-table.js";

const NO_ARRIVALS = "the check files put it there only so that no run is begun, and the catalog keeps no list of the starts that arrived";
const ONE_ROUTE = "one PUT takes every valid content, so this rule's call is also the call of a first put and of a put of older content, which the model gives to other rules";

afterAll(() => Promise.all(floorBackends.map((backend) => backend.close())));

describe.each(floorBackends)("a repository's own version of a line, on $name", (backend) => {
  const { table, read } = ownPutsTable(backend);
  const leftOut = { facts: { startArrived: NO_ARRIVALS }, forbiddenCalls: { "lines-same-content-is-put-again": ONE_ROUTE } };

  testModel({ checkFile: new URL("own-puts.maude", import.meta.url), module: "ASSEMBLY-LINES-OWN-PUTS-REPLAY", requests: ["lineDraft"], leftOut }, table, read);
});

describe.each(floorBackends)("the put of a line's older content, on $name", (backend) => {
  const { table, read } = olderPutsTable(backend);
  const leftOut = { facts: { startArrived: NO_ARRIVALS }, forbiddenCalls: { "lines-same-content-is-put-again": ONE_ROUTE } };

  testModel({ checkFile: new URL("older-puts.maude", import.meta.url), module: "ASSEMBLY-LINES-OLDER-PUTS-REPLAY", requests: ["lineDraft", "linePutAgainLeft"], leftOut }, table, read);
});
