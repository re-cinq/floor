import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../blobs/floor.js";
import { putsTable } from "./puts-table.js";

describe.each(floorBackends)("the puts of a schedule on $name", (backend) => {
  const { table, read } = putsTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("puts.maude", import.meta.url), module: "SCHEDULES-PUTS-REPLAY", requests: ["scheduleUnmade", "triggerLeft"] }, table, read);
});
