import { afterAll, afterEach, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { agentsTable } from "./agents-table.js";

const leftOut = {
  facts: { startArrived: "a start that arrived for a subject is held here only so that none is made; replay/starting/subjects compares it" },
};

describe.each(floorBackends)("one visit of the local agents, on $name", (backend) => {
  const { table, read, close } = agentsTable(backend);

  afterEach(close);
  afterAll(backend.close);
  testModel({ checkFile: new URL("agents.maude", import.meta.url), module: "LOCAL-FLOOR-AGENTS-REPLAY", leftOut }, table, read);
});
