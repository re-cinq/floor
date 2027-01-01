import { describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import type { Given, Socketed } from "./replay.js";
import { liveTable } from "./table.js";

const LEFT_OUT = { facts: { unattendedVisits: "no store keeps this count of a walk, which derives it from the visits each time it is asked; ../fan-out/fan-out.replay.test.ts replays runs near the ceiling of 200 that it feeds", visitDispatch: "this model walks without the routing rules that queue a dispatch, so its states hold none; ../ending/refused-by-hand.replay.test.ts compares the queued dispatches", startArrived: "every start holds it only so that no other start is made: it stands for a start somebody asks for, of which the floor keeps nothing" } };

describe("a viewer that connects again to a run a start by hand has reopened", () => {
  const { open, read, readRun, sendEntry, end, connectAgain, succeed, fail, cancel } = liveTable();
  const start = (run: Given["run"], visit: Given["visit"], liveSocket: Socketed[]) => open({ run, visit, liveSocket });

  testModel(
    {
      checkFile: new URL("again.maude", import.meta.url),
      module: "LIVE-AGAIN-REPLAY",
      leftOut: {
        ...LEFT_OUT,
        forbiddenCalls: {
          "live-closed-viewer-connects-again": "a viewer may connect whenever it likes and the floor has nothing to refuse; the model walks only the connecting that finds a reopening",
        },
      },
    },
    { start, "live-run-is-read": readRun, "live-replay-sends-entry": sendEntry, "second-reports-success": succeed, "second-reports-failed": fail, "person-cancels-run": cancel, "live-entry-is-sent-as-it-happens": sendEntry, "live-watched-run-settles-and-closes": end, "live-replay-is-over": end, "live-replay-ends-at-settling": end, "live-closed-viewer-connects-again": connectAgain },
    read,
  );
});
