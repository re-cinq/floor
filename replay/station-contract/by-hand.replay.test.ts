import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { WALK_COUNTS } from "../agent-pods/reasons.js";
import { floorBackends } from "../floor.js";
import { byHandReplays } from "./by-hand-table.js";

const leftOut = { facts: { unattendedVisits: WALK_COUNTS.unattendedVisits } };

afterAll(() => Promise.all(floorBackends.map((backend) => backend.close())));

describe.each(floorBackends)("a start by hand on a cancelled run, on $name", (backend) => {
  const { table, read } = byHandReplays(backend);

  testModel({ checkFile: new URL("by-hand.maude", import.meta.url), module: "STATION-CONTRACT-BY-HAND-REPLAY", requests: ["reopenLeft"], leftOut }, table, read);
});
