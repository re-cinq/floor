import { describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import type { Given, Socketed } from "./replay.js";
import { liveTable } from "./table.js";

const LEFT_OUT = { facts: { unattendedVisits: "no store keeps this count of a walk, which derives it from the visits each time it is asked; ../fan-out/fan-out.replay.test.ts replays runs near the ceiling of 200 that it feeds", visitDispatch: "this model walks without the routing rules that queue a dispatch, so its states hold none; ../ending/refused-by-hand.replay.test.ts compares the queued dispatches", startArrived: "every start holds it only so that no other start is made: it stands for a start somebody asks for, of which the floor keeps nothing" } };

describe("a connection cut or closed in the middle of a replay", () => {
  const { open, read, readRun, sendEntry, end, comeBack, stopFloor, failRead } = liveTable();
  const start = (run: Given["run"], liveSocket: Socketed[], liveMishapLeft: string[]) =>
    open({ run, visit: [], liveSocket, liveMishapLeft: liveMishapLeft });

  testModel(
    { checkFile: new URL("drops.maude", import.meta.url), module: "LIVE-DROPS-REPLAY", requests: ["liveMishapLeft"], leftOut: LEFT_OUT },
    { start, "live-run-is-read": readRun, "live-replay-sends-entry": sendEntry, "live-replay-is-over": end, "live-replay-ends-at-settling": end, "live-viewer-comes-back": comeBack, "live-floor-stops": stopFloor, "live-run-cannot-be-read": failRead },
    read,
  );
});
