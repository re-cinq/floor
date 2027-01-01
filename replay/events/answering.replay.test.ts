import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { answeringTable } from "./answering-table.js";

const elsewhere = "the event here answers a visit before its line refuses; replay/events/queue.replay.test.ts replays this call with an event of its own";
const leftOut = {
  rules: {
    "events-loop-acks-handled-event": elsewhere,
    "events-handling-fails": elsewhere,
    "events-store-refuses-event": elsewhere,
    "events-one-line-refuses-beside-another": "the event here answers a visit and starts no second line; replay/events/lines.replay.test.ts replays it",
  },
};

describe.each(floorBackends)("an event that answers and is refused on $name", (backend) => {
  const { table, read } = answeringTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("answering.maude", import.meta.url), module: "EVENTS-ANSWERING-REPLAY", leftOut }, table, read);
});
