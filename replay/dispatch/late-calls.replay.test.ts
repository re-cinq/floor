import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { queueBackends } from "../event-queues.js";
import { lateCallsTable } from "./late-calls-table.js";

const leftOut = {
  facts: {
    startArrived: "it only keeps a run from being started, and this replay makes no run",
    visit: "this replay drives the event queue alone, which holds no visit; replay/dispatch/local and replay/given-up compare it",
    dispatchWorker: "the queue keeps no list of workers, a worker is only the name a claim carries",
    olderSdk: "the queue keeps nothing of a worker's SDK, the replay only makes an older one call without its name",
    slowHandler: "it is a property of the service's handler, which this replay does not run",
    visitAbort: "this replay drives the event queue alone, to which no report posts an abort; replay/dispatch/aborts and replay/dispatch/services compare it",
    handlerThrew: "this replay drives the event queue alone, which holds no report; replay/dispatch/services compares it",
  },
};

describe.each(queueBackends)("the late calls of a dispatch on $name", (backend) => {
  const { table, read } = lateCallsTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("late-calls.maude", import.meta.url), module: "DISPATCH-LATE-REPLAY", requests: ["lateCallLeft"], leftOut }, table, read);
});
