import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { doorsTable } from "./doors-table.js";

const leftOut = {
  facts: {
    unattendedVisits: "no store keeps this count of a walk, which derives it from the visits each time it is asked; ../fan-out/fan-out.replay.test.ts replays runs near the ceiling of 200 that it feeds",
    edgeTaken: "the floor counts the times an edge was taken from the visits each time it walks and stores no such count",
  },
};

afterAll(() => Promise.all(floorBackends.map((backend) => backend.close())));

describe.each(floorBackends)("starts through both doors on $name", (backend) => {
  const { table, read } = doorsTable(backend);

  testModel({ checkFile: new URL("doors.maude", import.meta.url), module: "STARTING-DOORS-REPLAY", requests: ["startAsked"], leftOut }, table, read);
});
