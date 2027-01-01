import { afterAll, afterEach, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { servicesTable } from "./services-table.js";

const checkFile = (name: string) => new URL(`${name}.maude`, import.meta.url);

const facts = {
  startArrived: "it only keeps a run from being started, and no step of this replay starts one",
};

const atWork = {
  facts: { ...facts, renewalLost: "the queue keeps nothing of a renewal that did not arrive" },
  rules: {
    "dispatch-renewals-are-lost": "the SDK renews once a minute and this replay moves no minute while a visit is in hand; replay/dispatch/late-calls replays this rule",
    "dispatch-fails-for-good": "the SDK dead-letters only what the floor refuses, replayed here as dispatch-service-report-is-refused; replay/given-up and replay/dispatch/late-calls replay this rule",
    "person-cancels-run": "a cancel changes nothing of what the SDK does with the dispatch in hand; replay/given-up compares a cancel of a claimed dispatch",
    "dispatch-acked-for-ended-visit": "only a cancel ends the visit here, and that step is left out; replay/given-up replays this rule",
    "dispatch-stale-claim-is-taken": "it follows only from a renewal that was lost, which is left out here; replay/dispatch/late-calls replays this rule",
    "start-arrives-for-subject": "no step of this replay starts a run; replay/starting replays it",
  },
};

const refused = {
  ...atWork,
  facts: { ...atWork.facts, answersUnlisted: "it is a property of the station's handler, which the floor keeps nothing of" },
};

describe.each(floorBackends)("a service of the station SDK on $name", (backend) => {
  const tables = servicesTable(backend);

  afterEach(tables.close);
  afterAll(backend.close);
  testModel({ checkFile: checkFile("services"), module: "DISPATCH-SERVICE-REPLAY", requests: ["dispatchWorker"], leftOut: atWork }, tables.returning, tables.read);
  testModel({ checkFile: checkFile("services-refused"), module: "DISPATCH-SERVICE-REFUSED-REPLAY", requests: ["dispatchWorker"], leftOut: refused }, tables.refused, tables.read);
  testModel({ checkFile: checkFile("services-abort"), module: "DISPATCH-SERVICE-ABORT-REPLAY", requests: ["dispatchWorker"], leftOut: { facts, rules: { "start-arrives-for-subject": atWork.rules["start-arrives-for-subject"] } } }, tables.aborting, tables.read);
});
