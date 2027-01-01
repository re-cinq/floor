import { afterAll, beforeAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { storeHarnesses } from "../../packages/store/src/store-harness.fixtures.js";
import { LEFT_OUT, type Harness } from "../ending/world.js";
import { outsideTable } from "./outside-table.js";

const REDELIVERED_ONCE = "the model lets a start event come a second time once only, by its own bookkeeping, and on a settled run or once the visit has reported the floor takes each one as one more start by hand, which reopens a settled run (runs:H1)";

const ELSEWHERE = "outside-unheld.maude and outside-answering.maude replay it in this file";

const REDELIVERY_LEFT_OUT = {
  ...LEFT_OUT,
  rules: {
    "routing-stray-start-refused": ELSEWHERE,
    "routing-walk-start-refused-on-finished-run": ELSEWHERE,
    "routing-event-finds-no-open-run": ELSEWHERE,
    "routing-event-report-finds-no-visit": "outside-unheld.maude replays it in this file",
    "routing-event-answers-and-starts-lines": "outside-answering.maude replays it in this file, on runs that have one visit of the human node",
    "next-node-cannot-open": "the rule opens the second station after the first, which the approval line does not have; replay/security/git-credential compares the step",
  },
  forbiddenCalls: { "routing-hand-start-redelivered": REDELIVERED_ONCE, "routing-hand-start-redelivered-after-report": REDELIVERED_ONCE },
};

const REPLAYS = [
  { world: "unheld" as const, title: "a run no event can answer", module: "ROUTING-OUTSIDE-UNHELD-REPLAY", requests: ["routingExtraLeft"], leftOut: LEFT_OUT },
  { world: "answering" as const, title: "two runs on one subject that wait for a person", module: "ROUTING-OUTSIDE-ANSWERING-REPLAY", requests: ["routingExtraLeft"], leftOut: LEFT_OUT },
  { world: "redelivery" as const, title: "a start by hand whose event comes twice", module: "ROUTING-OUTSIDE-REDELIVERY-REPLAY", requests: ["routingExtraLeft", "routingHandLeft"], leftOut: REDELIVERY_LEFT_OUT },
];

describe.each(storeHarnesses as Harness[])("events from outside on $name", (harness) => {
  beforeAll(harness.open);
  afterAll(harness.close);

  describe.each(REPLAYS)("$title", ({ world, module, requests, leftOut }) => {
    const { table, read } = outsideTable(harness, world);
    const checkFile = new URL(`outside-${world}.maude`, import.meta.url);

    testModel({ checkFile, module, requests, leftOut }, table, read);
  });
});
