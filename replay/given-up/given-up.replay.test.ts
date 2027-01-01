import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "./given-up-floor.js";
import { givenUpTable } from "./given-up-table.js";

const leftOut = {
  facts: {
    startArrived: "it only keeps a second run from being started, and no step of this replay starts one",
    sweepFailBackLeft: "it bounds how often this world lets a claim be failed or given up, and the floor holds no such count",
    sweepFailedBack: "only sweep-worker-fails-dispatch-back, which is left out here, adds it; replay/sweep/unclaimed compares it",
  },
  rules: {
    "sweep-worker-fails-dispatch-back": "the sweeper's world counts no attempt on the failed-back dispatch, while here the same call is dispatch-launch-fails-back and counts one; replay/sweep/unclaimed replays it",
    "next-node-cannot-open": "the line of this world leads from its first node to the exit, so it has no second node to be refused",
    "pod-launch-undone-on-refused-brief": "the claim loop asks for the brief again only inside the tick that launched, which has ended when this step fires here; packages/agent-runner/src/claim-loop-recheck.test.ts holds it",
  },
  forbiddenCalls: {
    "dispatch-cluster-agent-creates-agent": "in an ended or withheld visit the launcher is never reached, so this call is the ack or the dead-letter of the rules that share the failing launch",
    ...Object.fromEntries(
      ["node-result", "review-result", "no-marker", "unreadable-marker", "success-marker"].map((ending) => [
        `dispatch-agent-ends-with-${ending}`,
        "the sink takes a result for any open visit with a live token, also with no Agent made or after a cancel, where the model lets no agent end and walks a late report only as a posted one, in report-arrives-on-settled-run and report-fails-on-settled-run",
      ]),
    ),
  },
};

describe.each(floorBackends)("a visit nobody can start, on $name", (backend) => {
  const { table, read } = givenUpTable(backend);

  afterAll(backend.close);
  testModel({ checkFile: new URL("given-up.maude", import.meta.url), module: "GIVEN-UP-REPLAY", requests: ["sweepFailBackLeft"], leftOut }, table, read);
});
