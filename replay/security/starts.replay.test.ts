import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { LATE_CANNOT_OPEN, WALK_COUNTS } from "../agent-pods/reasons.js";
import { floorBackends } from "../floor.js";
import { startsTable } from "./starts-table.js";

const leftOut = {
  facts: WALK_COUNTS,
  rules: {
    "security-token-expires": "no time passes in this world; tokens.replay.test.ts moves the clock past the expiry of a token",
    "start-arrives-for-subject": "a start here is only what the token of a visit asks for; replay/starting/subjects replays one that arrives of itself",
  },
  forbiddenCalls: LATE_CANNOT_OPEN,
};

afterAll(() => Promise.all(floorBackends.map((backend) => backend.close())));

describe.each(floorBackends)("a visit token at the start route, on $name", (backend) => {
  const { table, read } = startsTable(backend);

  testModel({ checkFile: new URL("starts.maude", import.meta.url), module: "SECURITY-STARTS-REPLAY", requests: ["visitToken"], leftOut }, table, read);
});
