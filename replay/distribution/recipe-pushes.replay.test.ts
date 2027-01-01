import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { recipesTable } from "./recipes-table.js";

describe.each(floorBackends)("the recipes a cluster agent pushes, over an in-memory Kubernetes, on $name", (backend) => {
  const { pushes, read, stop } = recipesTable(backend);

  afterAll(async () => {
    await stop();
    await backend.close();
  });

  testModel({ checkFile: new URL("recipe-pushes.maude", import.meta.url), module: "DISTRIBUTION-PUSHES-REPLAY", requests: ["recipePushLeft"] }, pushes, read);
});
