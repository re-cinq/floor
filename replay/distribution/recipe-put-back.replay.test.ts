import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { recipesTable } from "./recipes-table.js";

describe.each(floorBackends)("a definition put back to a version whose recipe is still there, on $name", (backend) => {
  const { putBack, read, stop } = recipesTable(backend);

  afterAll(async () => {
    await stop();
    await backend.close();
  });

  testModel({ checkFile: new URL("recipe-put-back.maude", import.meta.url), module: "DISTRIBUTION-PUT-BACK-REPLAY", requests: ["recipePushLeft"] }, putBack, read);
});
