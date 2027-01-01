import { describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { savedTable } from "./saved-table.js";

const leftOut = {
  facts: {
    startArrived: "a start that arrived for a subject is held here only so that none is made; replay/starting/subjects compares it",
    localSavedState: "a floor holds no mark that it is about to start from a file: the saved file is all there is before the start",
  },
};

describe("a floor that starts from its saved state, on memory", () => {
  const { table, read, close } = savedTable();

  testModel({ checkFile: new URL("saved.maude", import.meta.url), module: "LOCAL-FLOOR-SAVED-REPLAY", leftOut }, table, read);
  close();
});
