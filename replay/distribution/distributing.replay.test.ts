import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { distributingTable } from "./distributing-table.js";

describe.each(floorBackends)("a definition on its way to the clusters, on $name", (backend) => {
  const { table, unknown, local, read, readUnknown, readLocal, stop } = distributingTable(backend);

  afterAll(async () => {
    await stop();
    await backend.close();
  });

  testModel({ checkFile: new URL("distributing.maude", import.meta.url), module: "DISTRIBUTION-DISTRIBUTING-REPLAY", requests: ["distributionPutAsked"] }, table, read);

  const created = "this world's cluster comes to be by a registration, and POST /clusters is replayed by replay/presence/clusters.replay.test.ts";
  const tags = "a registration with other tags is replayed by replay/distribution/registering.replay.test.ts";

  testModel(
    {
      checkFile: new URL("unknown-cluster.maude", import.meta.url),
      module: "DISTRIBUTION-UNKNOWN-REPLAY",
      requests: ["clusterToCreate"],
      leftOut: {
        rules: {
          "cluster-is-created": created,
          "cluster-agent-registers": "a created cluster's first registration is replayed by replay/presence/clusters.replay.test.ts",
          "distribution-agent-registers-fewer-tags": tags,
          "distribution-agent-registers-created-tags": tags,
        },
        facts: { clusterTags: "only a cluster made by POST /clusters holds tags here, and replay/distribution/registering.replay.test.ts compares them" },
      },
    },
    unknown,
    readUnknown,
  );

  testModel({ checkFile: new URL("local-agents.maude", import.meta.url), module: "DISTRIBUTION-LOCAL-REPLAY" }, local, readLocal);
});
