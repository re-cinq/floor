import { afterAll, afterEach, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { useLauncherHarness } from "../../packages/agent-runner/src/local-cli-launcher.fixtures.js";
import { floorBackends } from "../blobs/floor.js";
import { localTable } from "./local-table.js";

describe.each(floorBackends)("the local agents with one visit, on $name", (backend) => {
  const harness = useLauncherHarness();
  const { table, read, close } = localTable(backend, harness);

  afterEach(close);
  afterAll(backend.close);
  testModel({ checkFile: new URL("local.maude", import.meta.url), module: "DISPATCH-LOCAL-REPLAY", requests: ["dispatchWorker"] }, table, read);
});
