import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { recipesTable } from "./recipes-table.js";

describe.each(floorBackends)("the recipes visits run, over an in-memory Kubernetes, on $name", (backend) => {
  const { visits, read, stop } = recipesTable(backend);

  afterAll(async () => {
    await stop();
    await backend.close();
  });

  testModel({ checkFile: new URL("recipes.maude", import.meta.url), module: "DISTRIBUTION-RECIPES-REPLAY" }, visits, read);
});
