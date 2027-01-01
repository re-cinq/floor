import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { queueBackends } from "../event-queues.js";
import { dueTable } from "./due-table.js";

describe.each(queueBackends)("an event posted for later on $name", (backend) => {
  const { table, read } = dueTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("due.maude", import.meta.url), module: "EVENTS-DUE-REPLAY" }, table, read);
});
