import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { WALK_COUNTS } from "../agent-pods/reasons.js";
import { floorBackends } from "../floor.js";
import { freshReplays } from "./opening-table.js";

const NO_ENUM = "the first station of this line lists no enum; opening.replay.test.ts posts a value outside one";

afterAll(() => Promise.all(floorBackends.map((backend) => backend.close())));

describe.each(floorBackends)("what is fresh after a person's report, on $name", (backend) => {
  const { read, table } = freshReplays(backend);
  const leftOut = { facts: WALK_COUNTS, rules: { "contract-agent-gives-value-outside-enum": NO_ENUM } };

  testModel({ checkFile: new URL("fresh.maude", import.meta.url), module: "STATION-CONTRACT-FRESH-REPLAY", leftOut }, table, read);
});
