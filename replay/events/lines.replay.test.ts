import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { linesTable } from "./lines-table.js";

const elsewhere = "the event here is one two lines declare; replay/events/queue.replay.test.ts replays this call on the queue with an event of its own";
const leftOut = { rules: { "events-loop-acks-handled-event": elsewhere, "events-handling-fails": elsewhere, "events-store-refuses-event": elsewhere } };

describe.each(floorBackends)("an event two lines declare on $name", (backend) => {
  const { table, read } = linesTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("lines.maude", import.meta.url), module: "EVENTS-LINES-REPLAY", requests: ["lateCallOnSettledLeft"], leftOut }, table, read);
});
