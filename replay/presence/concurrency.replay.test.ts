import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { concurrencyTable } from "./concurrency-table.js";

const leftOut = {
  rules: { "person-cancels-run": "a cancel is no rule of presence; replay/routing/stopping.replay.test.ts replays it" },
  forbiddenCalls: { "concurrency-journal-entry-is-numbered": "the model stops the journal at two entries to end its search, and the floor's journal has no such bound" },
};

describe.each(floorBackends)("a run met twice on $name", (backend) => {
  const { table, read } = concurrencyTable(backend);

  afterAll(backend.close);
  testModel(
    { checkFile: new URL("concurrency.maude", import.meta.url), module: "PRESENCE-CONCURRENCY-REPLAY", requests: ["startRedeliveryLeft", "lateReportLeft"], leftOut },
    table,
    read,
  );
});
