import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { putsTable } from "./puts-table.js";

describe.each(floorBackends)("the put of a migration on $name", (backend) => {
  const { table, read } = putsTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("puts.maude", import.meta.url), module: "MIGRATIONS-PUTS-REPLAY", requests: ["migrationPutLeft"] }, table, read);
});
