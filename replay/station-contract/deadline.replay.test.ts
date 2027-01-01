import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { openingReplays } from "./opening-table.js";
import type { Latest } from "./opening-replay.js";

const checkFile = (name: string) => new URL(`${name}.maude`, import.meta.url);

afterAll(() => Promise.all(floorBackends.map((backend) => backend.close())));

describe.each(floorBackends)("the deadline of the inspector's visit, on $name", (backend) => {
  const { open, read, deadline } = openingReplays(backend);
  const start = (stationLatest: Latest) => open({ line: "strict", stationLatest, settledReportLeft: [] });

  testModel({ checkFile: checkFile("deadline"), module: "STATION-CONTRACT-DEADLINE-REPLAY" }, { start, ...deadline }, read);
});
