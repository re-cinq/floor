import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../blobs/floor.js";
import { ticksTable } from "./ticks-table.js";

describe.each(floorBackends)("the tick of a schedule under a visit's post on $name", (backend) => {
  const { table, read } = ticksTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("ticks.maude", import.meta.url), module: "SCHEDULES-TICKS-REPLAY", requests: ["keyPostLeft"] }, table, read);
});
