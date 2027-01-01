import { describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { NO_AGENT_KEPT, NO_ARRIVED_START, UNDONE_LAUNCH } from "./reasons.js";
import { sinkTable } from "./sink-table.js";

const leftOut = {
  facts: { startArrived: NO_ARRIVED_START, agentResource: NO_AGENT_KEPT },
  rules: { "pod-launch-undone-on-refused-brief": UNDONE_LAUNCH },
};

describe("the events a pod posts to the sink, on memory", () => {
  const { table, read } = sinkTable();

  testModel({ checkFile: new URL("sink.maude", import.meta.url), module: "AGENT-PODS-SINK-REPLAY", requests: ["sinkEventLeft"], leftOut }, table, read);
});
