import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { recipesTable } from "./recipes-table.js";

describe.each(floorBackends)("the recipes of visits with a gateway token, over an in-memory Kubernetes, on $name", (backend) => {
  const { gateway, read, stop } = recipesTable(backend);

  afterAll(async () => {
    await stop();
    await backend.close();
  });

  testModel({ checkFile: new URL("gateway-recipes.maude", import.meta.url), module: "DISTRIBUTION-GATEWAY-RECIPES-REPLAY" }, gateway, read);
});
