import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { storeBackends } from "./stopping-stores.js";
import { stoppingTable } from "./stopping-table.js";

const leftOut = {
  facts: {
    startArrived: "every start holds it only so that no other start is made: it stands for a start somebody asks for, of which the floor keeps nothing",
    unattendedVisits: "no store keeps this count of a walk, which derives it from the visits each time it is asked; ../fan-out/fan-out.replay.test.ts replays runs near the ceiling of 200 that it feeds",
  },
};

describe.each(storeBackends)("what a stop leaves in the queue on $name", (backend) => {
  const { table, read } = stoppingTable(backend);
  const model = { checkFile: new URL("stopping.maude", import.meta.url), module: "ROUTING-STOPPING-REPLAY", requests: ["routingExtraLeft", "routingReportLeft"], leftOut };

  afterAll(backend.close);
  testModel(model, table, read);
});
