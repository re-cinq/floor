import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { clustersTable } from "./clusters-table.js";

const leftOut = {
  facts: { olderAgent: "the floor holds nothing of which agent runs a cluster: the replay plays the older one by registering with its tags alone" },
};

describe.each(floorBackends)("the presence of clusters on $name", (backend) => {
  const { table, read } = clustersTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("clusters.maude", import.meta.url), module: "PRESENCE-CLUSTERS-REPLAY", requests: ["clusterToCreate"], leftOut }, table, read);
});
