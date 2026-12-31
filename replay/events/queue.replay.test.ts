import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { queueBackends } from "../event-queues.js";
import { queueTable } from "./queue-table.js";

describe.each(queueBackends)("the queue under the loop on $name", (backend) => {
  const { table, read } = queueTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("queue.maude", import.meta.url), module: "EVENTS-QUEUE-REPLAY", requests: ["lateCallOnSettledLeft"] }, table, read);
});
