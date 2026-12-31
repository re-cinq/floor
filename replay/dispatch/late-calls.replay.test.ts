import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { queueBackends } from "../event-queues.js";
import { lateCallsTable } from "./late-calls-table.js";

describe.each(queueBackends)("the late calls of a dispatch on $name", (backend) => {
  const { table, read } = lateCallsTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("late-calls.maude", import.meta.url), module: "DISPATCH-LATE-REPLAY", requests: ["lateCallLeft"] }, table, read);
});
