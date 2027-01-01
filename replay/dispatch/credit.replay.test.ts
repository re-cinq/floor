import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { creditTable } from "./credit-table.js";

const AFTER_CLAIM = "it is what a cluster agent does with a claimed dispatch, which no hold touches";

const leftOut = {
  facts: {
    startArrived: "it only keeps a run from being started, and no step of this replay starts one",
    dispatchWorker: "the floor keeps no list of the workers that pull from its queue",
    stoppedWorker: "the floor keeps no list of the workers that pull from its queue; replay/given-up compares a stopped one",
    agentResource: "an Agent resource lives in a cluster and the floor keeps no record of one",
    staleClaim: "a claim grows stale only by the step that ages it, which is left out here",
  },
  rules: {
    "person-cancels-run": "a cancel is no part of a hold; replay/given-up replays it",
    "dispatch-acked-for-ended-visit": `${AFTER_CLAIM}; replay/given-up replays this rule`,
    "dispatch-stale-claim-is-taken": `${AFTER_CLAIM}; replay/dispatch/late-calls replays this rule`,
    "dispatch-cluster-agent-creates-agent": `${AFTER_CLAIM}; replay/dispatch/redelivery replays this rule`,
    "dispatch-launch-fails-back": `${AFTER_CLAIM}; replay/dispatch/redelivery replays this rule`,
    "dispatch-claim-grows-stale": `${AFTER_CLAIM}; replay/dispatch/late-calls replays this rule`,
    "dispatch-fails-for-good": `${AFTER_CLAIM}; replay/given-up replays this rule`,
    "dispatch-cluster-agent-stops": "a cluster agent that stops claims nothing, held or not; replay/given-up replays this rule",
  },
  forbiddenCalls: {
    "dispatch-agent-reports-out-of-credit": "the floor takes a report on any open visit and keeps no record of an Agent to ask for one",
  },
};

describe.each(floorBackends)("the hold for a provider out of credit on $name", (backend) => {
  const { table, read } = creditTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("credit.maude", import.meta.url), module: "DISPATCH-CREDIT-REPLAY", requests: ["dispatchWorker"], leftOut }, table, read);
});
