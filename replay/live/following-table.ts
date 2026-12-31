// From each rule that fires in following.maude to the step of the replay that does it. The two reports share the run store's report, and every entry the viewer is sent is one read of the journal.
import { FollowingReplay, type Given, type JournalHarness } from "./following-replay.js";

export function followingTable(harness: JournalHarness) {
  let replay: FollowingReplay;

  const start = async (runAbout: Given["runAbout"], reopenLeft: Given["reopenLeft"], liveCaughtUp: Given["liveCaughtUp"], liveSocket: Given["liveSocket"]) => {
    replay = await FollowingReplay.open(harness, { runAbout, reopenLeft, liveCaughtUp, liveSocket });
  };

  const succeed = () => replay.report("success");
  const fail = () => replay.report("failed");
  const cancel = () => replay.cancel();
  const startSecond = () => replay.startSecondByHand();
  const readNext = (viewer: string) => replay.readNext(viewer);

  return {
    read: () => replay.read(),
    table: {
      start,
      "second-reports-success": succeed,
      "second-reports-failed": fail,
      "person-cancels-run": cancel,
      "person-starts-node-by-hand": startSecond,
      "live-entry-is-sent-as-it-happens": readNext,
    },
  };
}
