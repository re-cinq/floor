import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { fanOutBackends } from "./fan-out-stores.js";
import { fanOutByHandTable } from "./fan-out-table.js";

const derived = "the floor counts it from the visits each time it walks and stores no such count";
const leftOut = { facts: { unattendedVisits: derived, edgeTaken: derived } };

describe.each(fanOutBackends)("the body of a fan-out started by hand, on $name", (backend) => {
  afterAll(backend.close);

  const { table, read } = fanOutByHandTable(backend);
  const checkFile = new URL("by-hand.maude", import.meta.url);

  testModel({ checkFile, module: "FAN-OUT-BY-HAND-REPLAY", leftOut, requests: ["fanoutHandLeft"] }, table, read);
});
