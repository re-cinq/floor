import { afterAll, beforeAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { storeHarnesses } from "../../packages/store/src/store-harness.fixtures.js";
import type { Stores } from "./conversations-replay.js";
import { conversationsTable } from "./conversations-table.js";

describe.each(storeHarnesses as Stores[])("the conversation a visit is given, on $name", (stores) => {
  const { table, read } = conversationsTable(stores);

  beforeAll(stores.open);
  afterAll(stores.close);
  testModel({ checkFile: new URL("conversations.maude", import.meta.url), module: "AGENT-PODS-CONVERSATIONS-REPLAY" }, table, read);
});
