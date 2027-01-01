import { describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import type { Given, Socketed } from "./replay.js";
import { liveTable } from "./table.js";

const LEFT_OUT = { facts: { unattendedVisits: "no store keeps this count of a walk, which derives it from the visits each time it is asked; ../fan-out/fan-out.replay.test.ts replays runs near the ceiling of 200 that it feeds", visitDispatch: "this model walks without the routing rules that queue a dispatch, so its states hold none; ../ending/refused-by-hand.replay.test.ts compares the queued dispatches", startArrived: "every start holds it only so that no other start is made: it stands for a start somebody asks for, of which the floor keeps nothing" } };

describe("a viewer that watches a cancelled run whose visit the sweeper fails late", () => {
  const { open, read, sendEntry, end, succeed, fail, cancel, sweep } = liveTable();
  const start = (run: Given["run"], visit: Given["visit"], liveSocket: Socketed[], liveLateReportLeft: unknown[]) => open({ run, visit, liveSocket, liveLateReportLeft });

  testModel(
    { checkFile: new URL("late.maude", import.meta.url), module: "LIVE-LATE-REPLAY", requests: ["liveLateReportLeft"], leftOut: { ...LEFT_OUT, forbiddenCalls: { "live-sweeper-reports-visit-left-open": "the floor's sweeper also fails an overdue visit of a run that is open, by rules of the sweep spec this model does not hold; ../sweep/pods.replay.test.ts replays a sweeper" } } },
    { start, "second-reports-success": succeed, "second-reports-failed": fail, "person-cancels-run": cancel, "live-sweeper-reports-visit-left-open": sweep, "live-entry-is-sent-as-it-happens": sendEntry, "live-watched-run-settles-and-closes": end, "live-finished-run-closes-after-late-report": end },
    read,
  );
});
