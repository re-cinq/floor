import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { retentionTable } from "./retention-table.js";

const leftOut = { facts: { routingStopDone: "the model's own mark that a stop has dropped what it drops, which the floor does not keep" } };

describe.each(floorBackends)("the retention of events on $name", (backend) => {
  const { table, read } = retentionTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("retention.maude", import.meta.url), module: "EVENTS-RETENTION-REPLAY", leftOut }, table, read);
});
