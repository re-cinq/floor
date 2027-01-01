import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { rememberingTable } from "./remembering-table.js";

const onTicks = "the tick here starts a line; replay/schedules/ticks.replay.test.ts replays this step of a tick";
const oneRun = "each world has one run still to begin, so the model begins no other once that one has settled, and the floor does";
const leftOut = {
  forbiddenCalls: { "start-begins-run": oneRun, "start-joins-open-run": oneRun },
  rules: {
    "schedule-tick-is-refused": onTicks,
    "schedule-tick-fails-and-waits": onTicks,
    "schedule-is-deleted": "no delete is part of remembering a start; replay/schedules/puts.replay.test.ts replays it",
  },
};

describe.each(floorBackends)("the schedule a run remembers on $name", (backend) => {
  const { table, read } = rememberingTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("remembering.maude", import.meta.url), module: "SCHEDULES-REMEMBERING-REPLAY", requests: ["settledStartLeft", "scheduleExtraTick"], leftOut }, table, read);
});
