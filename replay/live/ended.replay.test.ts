import { describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import type { Dial, Given } from "./replay.js";
import { liveTable } from "./table.js";

const LEFT_OUT = { facts: { unattendedVisits: "no store keeps this count of a walk, which derives it from the visits each time it is asked; ../fan-out/fan-out.replay.test.ts replays runs near the ceiling of 200 that it feeds", visitDispatch: "this model walks without the routing rules that queue a dispatch, so its states hold none; ../ending/refused-by-hand.replay.test.ts compares the queued dispatches", startArrived: "every start holds it only so that no other start is made: it stands for a start somebody asks for, of which the floor keeps nothing" } };

describe("viewers of a run that has settled, and callers the floor closes at once", () => {
  const { open, read, dial, readRun, sendEntry, end, sweep } = liveTable();
  const start = (run: Given["run"], visit: Given["visit"], liveDial: Dial[], liveLateReportLeft: unknown[]) => open({ run, visit, liveDial, liveLateReportLeft });

  testModel(
    { checkFile: new URL("ended.maude", import.meta.url), module: "LIVE-ENDED-REPLAY", requests: ["liveDial", "liveLateReportLeft"], leftOut: LEFT_OUT },
    { start, "live-run-is-read": readRun, "live-replay-sends-entry": sendEntry, "live-replay-is-over": end, "live-viewer-connects": dial, "live-caller-without-service-token-is-closed": dial, "live-unknown-run-is-closed": dial, "live-after-not-whole-is-closed": dial, "live-sweeper-reports-visit-left-open": sweep },
    read,
  );
});
