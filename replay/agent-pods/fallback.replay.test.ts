import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { fallbackTable } from "./fallback-table.js";
import { LATE_CANNOT_OPEN, NO_AGENT_KEPT, NO_ARRIVED_START, UNDONE_LAUNCH, WALK_COUNTS } from "./reasons.js";

const UNRECORDED_END = "the rules of specs/dispatch say nothing of the records the sink keeps, and ../dispatch/listed.replay.test.ts replays them";

const LATE_POD_END = "on a cancelled run the floor records a pod's failed end on the open visit, which the model walks as report-fails-on-settled-run, compared here as a posted report";

const leftOut = {
  facts: {
    startArrived: NO_ARRIVED_START,
    agentResource: NO_AGENT_KEPT,
    catalogAnswer: "the floor holds a model catalog only for a registered cluster and this replay registers none; packages/store/src/model-availability.test.ts checks what it answers from one",
    agentSilent: "the floor stores the outcome it read from the agent's result and no mark that the agent printed no marker",
    ...WALK_COUNTS,
  },
  forbiddenCalls: { "sink-phase-fails": LATE_POD_END, "sink-fallback-run-fails": LATE_POD_END, ...LATE_CANNOT_OPEN },
  rules: {
    ...Object.fromEntries(["success-marker", "node-result", "review-result", "unreadable-marker", "no-marker"].map((ending) => [`dispatch-agent-ends-with-${ending}`, UNRECORDED_END])),
    "pod-launch-undone-on-refused-brief": UNDONE_LAUNCH,
  },
};

describe.each(floorBackends)("the second run of an agent with a model fallback, on $name", (backend) => {
  const { table, read } = fallbackTable(backend);

  afterAll(() => backend.close());

  testModel({ checkFile: new URL("fallback.maude", import.meta.url), module: "AGENT-PODS-FALLBACK-REPLAY", requests: ["sinkRepeatLeft", "recordOf"], leftOut }, table, read);
});
