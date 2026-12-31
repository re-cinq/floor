import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { changeTable } from "./cluster-work-change-table.js";
import { dispatchTable } from "./cluster-work-dispatch-table.js";

const workFile = new URL("cluster-work.maude", import.meta.url);
const changeFile = new URL("cluster-change.maude", import.meta.url);

describe.each(floorBackends)("the work of a cluster agent, running and paused, on $name", (backend) => {
  const dispatch = dispatchTable(backend);
  const change = changeTable(backend);

  afterAll(() => backend.close());

  testModel({ checkFile: workFile, module: "DISTRIBUTION-DISPATCH-REPLAY", requests: ["clusterPauseAsked", "clusterResumeAsked"] }, dispatch.table, dispatch.read);

  testModel({ checkFile: changeFile, module: "DISTRIBUTION-CHANGE-REPLAY", requests: ["clusterPauseAsked"] }, change.table, change.read);
});
