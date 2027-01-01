// From each rule of feed.maude that fires to the step of the replay that does it. Every replay starts on a floor of its own.
import type { ListeningBackend } from "./feed-listening.js";
import { FeedReplay, type Given } from "./feed-replay.js";

export function feedTable(backend: ListeningBackend) {
  let replay: FeedReplay | undefined;

  const start = async (liveDial: Given["liveDial"], liveLeaveLeft: Given["liveLeaveLeft"], liveMishapLeft: Given["liveMishapLeft"]) => {
    await replay?.close();
    replay = await FeedReplay.open(backend, { liveDial, liveLeaveLeft, liveMishapLeft });
  };

  const dial = (viewer: string, cursor: number) => replay!.dial(viewer, cursor);

  const comeBack = (viewer: string, cursor: number) => replay!.comeBack(viewer, cursor);
  const letReplayRead = (viewer: string) => replay!.letReplayRead(viewer);

  return {
    read: () => replay!.read(),
    close: async () => {
      await replay?.close();
      await backend.close();
    },
    table: {
      start,
      "live-viewer-connects": dial,
      "live-viewer-is-one-too-many": dial,
      ...readingSteps(() => replay!),
      "live-replay-sends-entry": letReplayRead,
      "live-viewer-comes-back": comeBack,
      "live-viewer-comes-back-to-a-full-run": comeBack,
      "live-replay-ends-at-settling": letReplayRead,
    },
  };
}

/** The steps that meet a viewer whose run the floor is reading. */
function readingSteps(current: () => FeedReplay) {
  const readRun = (viewer: string) => current().readRun(viewer);
  const leaveDuringRead = (viewer: string) => current().leaveDuringRead(viewer);
  const failToListen = (viewer: string) => current().failToListen(viewer);

  return {
    "live-run-is-read": readRun,
    "live-viewer-leaves-during-read": leaveDuringRead,
    "live-feed-cannot-listen": failToListen,
  };
}
