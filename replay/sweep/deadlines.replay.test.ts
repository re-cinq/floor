import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { deadlineFacts } from "./deadlines-facts.js";
import { DeadlinesWorld } from "./deadlines-world.js";

const FIRST_END = "the call is the end of the agent's first run posted to the sink, which the floor takes as a report where no fallback run is due; replay/agent-pods/fallback replays those ends";

const leftOut = {
  facts: { catalogAnswer: "the floor holds a model catalog only for a registered cluster and this replay registers none; packages/store/src/model-availability.test.ts checks what it answers from one" },
  rules: { "next-node-cannot-open": "the one line of this replay ends at its first node, so no node is there to open; replay/security/git-credential compares the step" },
  forbiddenCalls: { "sweep-agent-restarts-on-fallback": FIRST_END },
};

describe.each(floorBackends)("an agent visit nobody reports on, on $name", (backend) => {
  let world: DeadlinesWorld;
  const tick = async () => world.passTime();
  const fallsBack = () => world.firstRunFails();
  const sweeps = () => world.sweep();
  const cancels = () => world.cancel();

  const succeeds = () => world.report("success", { draft: "text" });
  const fails = () => world.report("failed");

  const table = {
    start: async (settledReportLeft: string[]) => {
      world = await DeadlinesWorld.open(backend, settledReportLeft);
    },
    "time-passes": tick,
    "sweep-agent-restarts-on-fallback": fallsBack,
    "sweep-fails-overdue-visit": sweeps,
    "first-reports-success": succeeds,
    "first-fails-and-is-tried-again": fails,
    "report-arrives-on-settled-run": succeeds,
    "report-fails-on-settled-run": fails,
    "person-cancels-run": cancels,
  };

  afterAll(backend.close);
  testModel({ checkFile: new URL("deadlines.maude", import.meta.url), module: "SWEEP-DEADLINES-REPLAY", leftOut }, table, () => deadlineFacts(world));
});
