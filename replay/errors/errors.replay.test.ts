import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../blobs/floor.js";
import { errorsTable } from "./errors-table.js";

describe.each(floorBackends)("an id that cannot be an id, on $name", (backend) => {
  const { table, read } = errorsTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("errors.maude", import.meta.url), module: "ERRORS-REPLAY", requests: ["errorsAskLeft"] }, table, read);
});
