import { afterAll, afterEach, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../blobs/floor.js";
import { localVendorTable } from "./local-vendor-table.js";

const AS_LOCAL = "replay/dispatch/local replays this rule";

const leftOut = {
  facts: {
    startArrived: "it only keeps a run from being started, and no step of this replay starts one",
    dispatchWorker: "the floor keeps no list of the workers that pull from its queue",
    stoppedWorker: "the floor keeps no list of the workers that pull from its queue; replay/dispatch/local compares a stopped one",
    staleClaim: "a claim grows stale only by the step that ages it, which is left out here",
  },
  rules: {
    "dispatch-claim-grows-stale": `a launch is answered in the tick that claimed it, so no claim of this replay ages; ${AS_LOCAL}`,
    "dispatch-stale-claim-is-taken": `it follows only from a claim that aged; ${AS_LOCAL}`,
    "dispatch-fails-for-good": "the local launcher refuses no launch for good; replay/given-up replays this rule",
    "local-agents-stop": `the local agents of this replay have no command to end; ${AS_LOCAL}`,
    "person-cancels-run": `a cancel ends the visit, which the local agents then ack; ${AS_LOCAL}`,
    "dispatch-acked-for-ended-visit": `only a cancel ends the visit here, and that step is left out; ${AS_LOCAL}`,
    "local-agents-abort": `a visit is aborted only after a cancel, which is left out here; ${AS_LOCAL}`,
    "start-arrives-for-subject": "no step of this replay starts a run; replay/starting replays it",
  },
};

describe.each(floorBackends)("a model with no local command on $name", (backend) => {
  const { table, read, close } = localVendorTable(backend);

  afterEach(close);
  afterAll(backend.close);
  testModel({ checkFile: new URL("local-vendor.maude", import.meta.url), module: "DISPATCH-LOCAL-VENDOR-REPLAY", requests: ["dispatchWorker"], leftOut }, table, read);
});
