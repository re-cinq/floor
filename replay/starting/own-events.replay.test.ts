import { describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { ownEventsTable } from "./own-events-table.js";

describe("the lines that start on internal.cost.missing, on memory", () => {
  const { table, read } = ownEventsTable();

  testModel({ checkFile: new URL("own-events.maude", import.meta.url), module: "STARTING-OWN-EVENTS-REPLAY" }, table, read);
});
