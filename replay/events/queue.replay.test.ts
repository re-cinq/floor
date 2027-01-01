import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { queueBackends } from "../event-queues.js";
import { queueTable } from "./queue-table.js";

const leftOut = {
  facts: {
    startArrived: "the check file puts it there only so that no run is begun, and the event queue keeps no list of the starts that arrived",
    leaseHeld: "the replay calls the event queue, which holds no lease: the lease is the floor loop's",
  },
  rules: { "events-lease-is-lost": "the event queue holds no lease to lose; apps/api/src/engine/loop.test.ts tests the loop that has lost it" },
};

describe.each(queueBackends)("the queue under the loop on $name", (backend) => {
  const { table, read } = queueTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("queue.maude", import.meta.url), module: "EVENTS-QUEUE-REPLAY", requests: ["lateCallOnSettledLeft"], leftOut }, table, read);
});
