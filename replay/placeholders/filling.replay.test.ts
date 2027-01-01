import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { LATE_CANNOT_OPEN, WALK_COUNTS } from "../agent-pods/reasons.js";
import { floorBackends } from "../floor.js";
import { FillingReplay } from "./filling-replay.js";

afterAll(() => Promise.all(floorBackends.map((backend) => backend.close())));

describe.each(floorBackends)("the prompt parameters of a walk, on $name", (backend) => {
  let replay: FillingReplay;

  const start = async (settledReportLeft: string[]) => {
    replay = await FillingReplay.open(backend, settledReportLeft);
  };

  const succeeds = () => replay.report("success");
  const fails = () => replay.report("failed");
  const draftOnly = () => replay.report("success", { draft: "text" });
  const cancels = () => replay.cancel();
  const table = {
    start,
    "first-reports-success": succeeds,
    "report-arrives-on-settled-run": succeeds,
    "next-node-cannot-open": draftOnly,
    "first-fails-and-is-tried-again": fails,
    "first-fails-past-iteration-max": fails,
    "second-reports-success": succeeds,
    "second-reports-failed": fails,
    "report-fails-on-settled-run": fails,
    "person-cancels-run": cancels,
  };

  testModel({ checkFile: new URL("filling.maude", import.meta.url), module: "PLACEHOLDERS-FILLING-REPLAY", leftOut: { facts: WALK_COUNTS, forbiddenCalls: LATE_CANNOT_OPEN } }, table, () => replay.read());
});
