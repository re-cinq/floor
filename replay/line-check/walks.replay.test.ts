import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "./floor.js";
import { walksTable } from "./walks-table.js";

afterAll(() => Promise.all(floorBackends.map((backend) => backend.close())));

describe.each(floorBackends)("a line of each shape the check speaks of, on $name", (backend) => {
  const { table, read } = walksTable(backend);

  testModel({ checkFile: new URL("walks.maude", import.meta.url), module: "LINE-CHECK-WALKS-REPLAY", requests: ["lineStartLeft"], leftOut: { facts: { unattendedVisits: "no store keeps this count of a walk, which derives it from the visits each time it is asked; ../fan-out/fan-out.replay.test.ts replays runs near the ceiling of 200 that it feeds" } } }, table, read);
});
