import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { listeningBackends } from "./feed-listening.js";
import { feedTable } from "./feed-table.js";

describe.each(listeningBackends)("the live feed of a run that may have 1 viewer, listening on $name", (backend) => {
  const { table, read, close } = feedTable(backend);

  afterAll(close);
  testModel({ checkFile: new URL("feed.maude", import.meta.url), module: "LIVE-FEED-REPLAY", requests: ["liveDial", "liveLeaveLeft", "liveMishapLeft"] }, table, read);
});
