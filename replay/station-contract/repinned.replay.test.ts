import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { LATE_CANNOT_OPEN, WALK_COUNTS } from "../agent-pods/reasons.js";
import { floorBackends } from "../floor.js";
import { openingReplays } from "./opening-table.js";
import type { Latest } from "./opening-replay.js";

const checkFile = (name: string) => new URL(`${name}.maude`, import.meta.url);

afterAll(() => Promise.all(floorBackends.map((backend) => backend.close())));

describe.each(floorBackends)("the version a pinned node opens on, on $name", (backend) => {
  const { open, read, walking } = openingReplays(backend);
  const start = (stationLatest: Latest, settledReportLeft: string[]) => open({ line: "sample", stationLatest, settledReportLeft });

  testModel({ checkFile: checkFile("repinned"), module: "STATION-CONTRACT-REPINNED-REPLAY", leftOut: { facts: WALK_COUNTS, forbiddenCalls: LATE_CANNOT_OPEN } }, { start, ...walking }, read);
});
