import { afterAll, beforeAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { storeHarnesses } from "../../packages/store/src/store-harness.fixtures.js";
import { NO_ARRIVED_START } from "./reasons.js";
import type { Stores } from "./conversations-replay.js";
import { conversationsTable } from "./conversations-table.js";

const leftOut = {
  facts: {
    startArrived: NO_ARRIVED_START,
    visitDispatch: "no start holds the dispatch of a visit and no conversation rule changes one, while the store enqueues one for each visit it opens; replay/dispatch/local compares them",
  },
};

describe.each(storeHarnesses as Stores[])("the conversation a visit is given, on $name", (stores) => {
  const { table, read } = conversationsTable(stores);

  beforeAll(stores.open);
  afterAll(stores.close);
  testModel({ checkFile: new URL("conversations.maude", import.meta.url), module: "AGENT-PODS-CONVERSATIONS-REPLAY", leftOut }, table, read);
});
