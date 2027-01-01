import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { endingTable } from "./ending-table.js";
import { NO_AGENT_KEPT, NO_ARRIVED_START, UNDONE_LAUNCH } from "./reasons.js";

const checkFile = (name: string) => new URL(`${name}.maude`, import.meta.url);

const UNRECORDED_END = "it reads the agent's result off a marker, which this pod posts none of; ../dispatch/listed.replay.test.ts replays it";

const leftOut = {
  facts: { startArrived: NO_ARRIVED_START, agentResource: NO_AGENT_KEPT, agentSilent: "the floor stores the outcome it read from the agent's result and no mark that the agent printed no marker" },
  rules: {
    ...Object.fromEntries(["success-marker", "node-result", "review-result", "unreadable-marker", "no-marker"].map((ending) => [`dispatch-agent-ends-with-${ending}`, UNRECORDED_END])),
    "pod-launch-undone-on-refused-brief": UNDONE_LAUNCH,
    "start-arrives-for-subject": "no step of this replay starts a run; replay/starting replays it",
    "person-cancels-run": "a cancel is no end of a pod; ./fallback.replay.test.ts compares an end after one",
  },
};

const ONE_SAVE = "the model bounds its world to one save, and the route takes every later save of an open visit, of which the report carries the last (agent-pods:S16)";

describe.each(floorBackends)("the end of a pod on $name", (backend) => {
  const { saved, erred, read } = endingTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: checkFile("ending-saved"), module: "AGENT-PODS-SAVED-REPLAY", leftOut: { ...leftOut, forbiddenCalls: { "conversation-archive-saved": ONE_SAVE } } }, saved, read);
  testModel({ checkFile: checkFile("ending-erred"), module: "AGENT-PODS-ERRED-REPLAY", leftOut }, erred, read);
});
