import { afterAll, beforeAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { storeHarnesses } from "../../packages/store/src/store-harness.fixtures.js";
import type { JournalHarness } from "./following-replay.js";
import { followingTable } from "./following-table.js";

describe.each(storeHarnesses as JournalHarness[])("a viewer of the journal of a run that is reopened, on $name", (harness) => {
  const { table, read } = followingTable(harness);

  beforeAll(harness.open);
  afterAll(harness.close);
  testModel({ checkFile: new URL("following.maude", import.meta.url), module: "LIVE-FOLLOWING-REPLAY", requests: ["reopenLeft"], leftOut: { facts: { unattendedVisits: "no store keeps this count of a walk, which derives it from the visits each time it is asked; ../fan-out/fan-out.replay.test.ts replays runs near the ceiling of 200 that it feeds", visitDispatch: "this model walks without the routing rules that queue a dispatch, so its states hold none; ../ending/refused-by-hand.replay.test.ts compares the queued dispatches", liveListening: "no socket is opened here, so the floor never listens; ./feed.replay.test.ts compares it" } } }, table, read);
});
