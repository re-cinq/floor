import { afterAll, beforeAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { storeHarnesses } from "../../packages/store/src/store-harness.fixtures.js";
import type { JournalHarness } from "./following-replay.js";
import { followingTable } from "./following-table.js";

describe.each(storeHarnesses as JournalHarness[])("a viewer of the journal of a run that is reopened, on $name", (harness) => {
  const { table, read } = followingTable(harness);

  beforeAll(harness.open);
  afterAll(harness.close);
  testModel({ checkFile: new URL("following.maude", import.meta.url), module: "LIVE-FOLLOWING-REPLAY", requests: ["reopenLeft"] }, table, read);
});
