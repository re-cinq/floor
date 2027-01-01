import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { LATE_CANNOT_OPEN, NO_ARRIVED_START, WALK_COUNTS } from "../agent-pods/reasons.js";
import { floorBackends } from "../floor.js";
import { tokensTable } from "./tokens-table.js";

const leftOut = {
  facts: { startArrived: NO_ARRIVED_START, ...WALK_COUNTS },
  forbiddenCalls: {
    "security-token-expires": "the step is the replay's clock moving on, which no code can refuse: the model walks no time past a visit that is done or whose run has ended",
    ...LATE_CANNOT_OPEN,
  },
};

describe.each(floorBackends)("the tokens of a visit whose agent names a model fallback, on $name", (backend) => {
  const { table, read } = tokensTable(backend);

  afterAll(() => backend.close());

  testModel({ checkFile: new URL("tokens.maude", import.meta.url), module: "SECURITY-TOKENS-REPLAY", requests: ["visitToken"], leftOut }, table, read);
});
