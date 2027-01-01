import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { followUpsTable } from "./follow-ups-table.js";

const leftOut = {
  facts: { routingStopDone: "the model's own mark that a stop has dropped what it drops, which the floor does not keep" },
  rules: { "person-cancels-run": "a cancel is no rule of events; replay/routing/stopping.replay.test.ts replays it" },
};

describe.each(floorBackends.filter(({ name }) => name === "memory"))("what a report enqueues on $name", (backend) => {
  const { table, read } = followUpsTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("follow-ups.maude", import.meta.url), module: "EVENTS-FOLLOW-UPS-REPLAY", leftOut }, table, read);
});
