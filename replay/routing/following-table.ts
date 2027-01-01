// From each rule that fires in following.maude to the step of the replay: the report is written in the store, and the floor's loop runs only once the line that follows is there.
import type { LineBody } from "../../packages/store/src/types.js";
import { endingLines } from "../ending/lines.js";
import type { Harness } from "../ending/world.js";
import { FollowingReplay } from "./following-replay.js";

export function followingTable(harness: Harness) {
  let replay: FollowingReplay;

  const start = async () => {
    replay = await FollowingReplay.open(harness, endingLines({}));
  };

  const succeeds = () => replay.reportSecond("success");
  const fails = () => replay.reportSecond("failed");
  const cancel = () => replay.cancel();
  const claims = (call: { stationRun: [string, string, number] }) => replay.claimDispatch(call);

  return {
    read: () => replay.read(),
    table: {
      start,
      "second-reports-success": succeeds,
      "second-reports-failed": fails,
      "person-cancels-run": cancel,
      "routing-worker-claims-dispatch": claims,
      ...followSteps(() => replay),
    },
  };
}

function followSteps(replayed: () => FollowingReplay) {
  const startsFollower = () => replayed().follow("follower", followingLine());
  const startsAlert = () => replayed().follow("alert", followingLine({ outcome: "failed" }));

  return { "routing-follower-line-starts": startsFollower, "routing-alert-line-starts": startsAlert };
}

/** A line of one marker that starts on a settled run and keeps whose run it was and how it settled. */
function followingLine(when?: { outcome: string }): LineBody {
  return {
    entry: "done",
    exit: "done",
    args: { about: { kind: "value" }, settledAs: { kind: "value" } },
    start: { on: ["internal.run.settled"], args: { about: "{runId}", settledAs: "{outcome}" }, ...(when && { when }) },
    nodes: [{ id: "done" }],
    edges: [],
  };
}
