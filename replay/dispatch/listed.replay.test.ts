import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../blobs/floor.js";
import { listedTable } from "./listed-table.js";

describe.each(floorBackends)("the outcome read from an agent's result on $name", (backend) => {
  const { table, read, close } = listedTable(backend);

  afterAll(close);
  testModel({ checkFile: new URL("listed.maude", import.meta.url), module: "DISPATCH-LISTED-REPLAY", forbiddenSteps: false }, table, read);
});
