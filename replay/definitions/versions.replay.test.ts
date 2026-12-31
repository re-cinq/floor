import { describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { definitionTable } from "./definition-table.js";
import { lineTable } from "./line-table.js";

const checkFile = new URL("versions.maude", import.meta.url);

describe("the puts of an agent definition, on memory", () => {
  const { table, read } = definitionTable();

  testModel({ checkFile, module: "DEFINITIONS-VERSIONS-REPLAY", requests: ["definitionPutAsked"] }, table, read);
});

describe("the puts of the floor-wide line, on memory", () => {
  const { table, read } = lineTable();

  testModel({ checkFile, module: "ASSEMBLY-LINES-VERSIONS-REPLAY", requests: ["lineDraft"] }, table, read);
});
