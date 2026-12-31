import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "./floor.js";
import { walksTable } from "./walks-table.js";

afterAll(() => Promise.all(floorBackends.map((backend) => backend.close())));

describe.each(floorBackends)("a line of each shape the check speaks of, on $name", (backend) => {
  const { table, read } = walksTable(backend);

  testModel({ checkFile: new URL("walks.maude", import.meta.url), module: "LINE-CHECK-WALKS-REPLAY", requests: ["lineStartLeft"] }, table, read);
});
