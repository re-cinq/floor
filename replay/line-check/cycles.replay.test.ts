import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { cyclesTable } from "./cycles-table.js";
import { floorBackends } from "./floor.js";

afterAll(() => Promise.all(floorBackends.map((backend) => backend.close())));

describe.each(floorBackends)("the puts of a line with a cycle, on $name", (backend) => {
  const { table, read } = cyclesTable(backend);

  testModel({ checkFile: new URL("cycles.maude", import.meta.url), module: "ASSEMBLY-LINES-CYCLES-REPLAY", requests: ["lineDraft"], leftOut: { facts: { startArrived: "every start holds it only so that no other start is made: it stands for a start somebody asks for, of which the floor keeps nothing" } } }, table, read);
});
