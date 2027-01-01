import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { redeliveryTable } from "./redelivery-table.js";

const checkFile = (name: string) => new URL(`${name}.maude`, import.meta.url);

const leftOut = {
  facts: {
    startArrived: "it only keeps a run from being started, and no step of this replay starts one",
    dispatchWorker: "the floor keeps no list of the workers that pull from its queue",
    stoppedWorker: "the floor keeps no list of the workers that pull from its queue; replay/given-up compares a stopped one",
    staleClaim: "a claim grows stale only by the step that ages it, which is left out here",
  },
  rules: {
    "dispatch-stale-claim-is-taken": "it follows only from a claim that aged, which is left out here; replay/dispatch/late-calls replays this rule",
    "dispatch-claim-grows-stale": "a launch is answered in the tick that claimed it, so no claim of this replay ages; replay/dispatch/late-calls replays this rule",
    "dispatch-fails-for-good": "a cluster agent dead-letters only a launch it refuses for good, which this replay makes none of; replay/given-up replays this rule",
    "dispatch-cluster-agent-stops": "stopping ends a cluster agent's claim loop whatever the dispatch holds; replay/given-up replays this rule",
    "person-cancels-run": "a cancel ends the visit, whose delivery is the ack of an ended visit and no redelivery; replay/given-up replays it",
    "dispatch-acked-for-ended-visit": "only a cancel ends the visit here, and that step is left out; replay/given-up replays this rule",
    "start-arrives-for-subject": "no step of this replay starts a run; replay/starting replays it",
  },
};

describe.each(floorBackends)("a dispatch delivered again on $name", (backend) => {
  const { fresh, found, read } = redeliveryTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: checkFile("redelivery"), module: "DISPATCH-REDELIVERY-REPLAY", requests: ["dispatchWorker"], leftOut }, fresh, read);
  testModel({ checkFile: checkFile("redelivery-found"), module: "DISPATCH-REDELIVERY-FOUND-REPLAY", requests: ["dispatchWorker"], leftOut }, found, read);
});
