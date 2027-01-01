import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { postingTable } from "./posting-table.js";

const leftOut = {
  facts: { routingStopDone: "the model's own mark that a stop has dropped what it drops, which the floor does not keep" },
  forbiddenCalls: { "events-event-is-posted-for-run": "the model posts for an open run alone, and the spec refuses no post with the id of a settled run, which POST /events queues" },
};

describe.each(floorBackends)("a post to the queue on $name", (backend) => {
  const { table, read } = postingTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("posting.maude", import.meta.url), module: "EVENTS-POSTING-REPLAY", requests: ["outsidePostsLeft", "runPostLeft"], leftOut }, table, read);
});
