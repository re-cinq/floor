import { afterAll, beforeAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { storeHarnesses } from "../../packages/store/src/store-harness.fixtures.js";
import { LEFT_OUT, type Harness } from "../ending/world.js";
import { followingTable } from "./following-table.js";

describe.each(storeHarnesses as Harness[])("the lines that follow a settled run on $name", (harness) => {
  const { table, read } = followingTable(harness);

  beforeAll(harness.open);
  afterAll(harness.close);
  testModel({ checkFile: new URL("following.maude", import.meta.url), module: "ROUTING-FOLLOWING-REPLAY", requests: ["routingExtraLeft"], leftOut: LEFT_OUT }, table, read);
});
