import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../blobs/floor.js";
import { abortsTable } from "./aborts-table.js";

const leftOut = {
  facts: {
    startArrived: "it only keeps a run from being started, and no step of this replay starts one",
    dispatchWorker: "the floor keeps no list of the workers that pull from its queue",
    stoppedWorker: "only the two stop rules, which are left out here, add it; replay/given-up and replay/dispatch/local compare it",
  },
  rules: {
    "dispatch-cluster-agent-stops": "stopping ends a cluster agent's claim loop, which this replay does not run; replay/given-up replays it",
    "local-agents-stop": "stopping ends the host's commands, which this replay does not run; replay/dispatch/local replays it",
  },
};

describe.each(floorBackends)("the aborts of a dispatch on $name", (backend) => {
  const { table, read } = abortsTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("aborts.maude", import.meta.url), module: "DISPATCH-ABORTS-REPLAY", leftOut }, table, read);
});
