import { describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { definitionTable } from "./definition-table.js";
import { lineTable } from "./line-table.js";

const leftOut = {
  facts: { startArrived: "the check files put it there only so that no run is begun, and the catalog keeps no list of the starts that arrived" },
};

describe("the puts of an agent definition, on memory", () => {
  const { table, read } = definitionTable();

  testModel({ checkFile: new URL("versions.maude", import.meta.url), module: "DEFINITIONS-VERSIONS-REPLAY", requests: ["definitionPutAsked"], leftOut }, table, read);
});

describe("the puts of the floor-wide line, on memory", () => {
  const { table, read } = lineTable();

  testModel({ checkFile: new URL("line-versions.maude", import.meta.url), module: "ASSEMBLY-LINES-VERSIONS-REPLAY", requests: ["lineDraft"], leftOut }, table, read);
});
