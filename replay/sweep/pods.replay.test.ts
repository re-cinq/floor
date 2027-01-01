import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { podsTable } from "./pods-table.js";

const TOLD_IN_PROCESS = "what the cluster agent told the floor is held inside its claim loop, which answers nothing about it; a second post would show as sweepPostRefused";
const PODS_END = "a pod ends whenever it ends, and neither the floor nor the cluster agent is asked";
const RESTART = "a process is restarted from outside, and where it had told nothing the restart shows in nothing it holds";

const leftOut = {
  facts: { sweepTold: TOLD_IN_PROCESS },
  rules: { "next-node-cannot-open": "the one line of this replay ends at its first node, so no node is there to open; replay/security/git-credential compares the step" },
  forbiddenCalls: { "sweep-agent-ends-without-report": PODS_END, "sweep-cluster-agent-restarts": RESTART },
};

describe.each(floorBackends)("an agent visit whose pod ends without a report, on $name", (backend) => {
  const { table, read, close } = podsTable(backend);

  afterAll(async () => {
    await close();
    await backend.close();
  });
  testModel({ checkFile: new URL("pods.maude", import.meta.url), module: "SWEEP-PODS-REPLAY", requests: ["sweepRestartLeft"], leftOut }, table, read);
});
