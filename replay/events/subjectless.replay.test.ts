import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { subjectlessTable } from "./subjectless-table.js";

const leftOut = {
  facts: { routingStopDone: "the model's own mark that a stop has dropped what it drops, which the floor does not keep" },
  rules: { "person-cancels-run": "a cancel is no rule of events; replay/routing/stopping.replay.test.ts replays it" },
};

describe.each(floorBackends)("an event that names no subject on $name", (backend) => {
  const { table, read } = subjectlessTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("subjectless.maude", import.meta.url), module: "EVENTS-SUBJECTLESS-REPLAY", requests: ["subjectlessStartWaits", "subjectlessAckLost"], leftOut }, table, read);
});
