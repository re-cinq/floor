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

  const readRun = (viewer: string) => replay!.readRun(viewer);
  const leaveDuringRead = (viewer: string) => replay!.leaveDuringRead(viewer);
  const failToListen = (viewer: string) => replay!.failToListen(viewer);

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
      "live-run-is-read": readRun,
      "live-viewer-leaves-during-read": leaveDuringRead,
      "live-feed-cannot-listen": failToListen,
    },
  };
}
