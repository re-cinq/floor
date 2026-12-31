import { describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { sinkTable } from "./sink-table.js";

describe("the events a pod posts to the sink, on memory", () => {
  const { table, read } = sinkTable();

  testModel({ checkFile: new URL("sink.maude", import.meta.url), module: "AGENT-PODS-SINK-REPLAY", requests: ["sinkEventLeft"] }, table, read);
});
