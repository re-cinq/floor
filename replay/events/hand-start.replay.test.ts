import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { handStartTable } from "./hand-start-table.js";

const leftOut = {
  facts: {
    queuedEvent: "the store queues an internal event each time a run does something, and the model keeps one per run and event: runEvent compares every one",
    routingStopDone: "the model's own mark that a stop has dropped what it drops, which the floor does not keep",
    unattendedVisits: "the model's own count, which the store works out from the visits when it walks and does not keep",
  },
  forbiddenCalls: {
    "events-hand-start-loses-ack": "losing an ack changes nothing in the store, and the model loses it only while the run is open to bound its walk",
    "events-unacked-hand-start-comes-again": "a claim grows old whether or not the run has settled, and the model says only the delivery after it settled again",
    "second-reports-success": "the store writes a report on the open visit of a cancelled run, which the runs models say as report-arrives-on-settled-run, replayed by replay/dispatch/listed.replay.test.ts",
    "second-reports-failed": "the store writes a report on the open visit of a cancelled run, which the runs models say as report-fails-on-settled-run, replayed by replay/dispatch/listed.replay.test.ts",
  },
};

describe.each(floorBackends)("a start by hand delivered again on $name", (backend) => {
  const { table, read } = handStartTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("hand-start.maude", import.meta.url), module: "EVENTS-HAND-START-REPLAY", requests: ["handAckLossLeft"], leftOut }, table, read);
});
