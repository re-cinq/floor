import { afterAll, afterEach, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { useLauncherHarness } from "../../packages/agent-runner/src/local-cli-launcher.fixtures.js";
import { floorBackends } from "../blobs/floor.js";
import { localTable } from "./local-table.js";

const leftOut = {
  facts: {
    startArrived: "it only keeps a run from being started, and no step of this replay starts one",
  },
  rules: {
    "dispatch-fails-for-good": "the local launcher refuses no launch for good; replay/given-up and replay/dispatch/late-calls replay this rule",
  },
  forbiddenCalls: {
    "dispatch-launch-fails-back": "for an ended visit the launcher is never asked, so this call is the ack of dispatch-acked-for-ended-visit",
  },
};

describe.each(floorBackends)("the local agents with one visit, on $name", (backend) => {
  const harness = useLauncherHarness();
  const { table, read, close } = localTable(backend, harness);

  afterEach(close);
  afterAll(backend.close);
  testModel({ checkFile: new URL("local.maude", import.meta.url), module: "DISPATCH-LOCAL-REPLAY", requests: ["dispatchWorker"], leftOut }, table, read);
});
