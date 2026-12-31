// From each rule that fires in archived-starts.maude to the step of the replay that does it. A start that begins a run and a start that is turned away are one call, and so are an archiving and its refusal.
import type { FloorBackend } from "../blobs/floor.js";
import type { BodyName } from "./archived-starts-facts.js";
import { ArchivedStartsReplay, type Ask, type Given } from "./archived-starts-replay.js";

export function archivedStartsTable(backend: FloorBackend) {
  let replay: ArchivedStartsReplay;

  const start = async (lineStartOffer: Given["lineStartOffer"], lineBringBackLeft: Given["lineBringBackLeft"], lineDraft: Given["lineDraft"]) => {
    replay = await ArchivedStartsReplay.open(backend, { lineStartOffer, lineBringBackLeft, lineDraft });
  };

  const makeStart = (ask: Ask) => replay.start(ask);
  const archiveLine = () => replay.archiveLine();
  const archiveOwn = () => replay.archiveOwnVersions();
  const put = (body: BodyName) => replay.put(body);
  const cancel = () => replay.cancel();

  return {
    read: () => replay.read(),
    table: {
      start,
      "lines-start-begins-run": makeStart,
      "lines-start-of-archived-is-refused": makeStart,
      "lines-line-is-archived": archiveLine,
      "lines-archiving-is-refused": archiveLine,
      "lines-own-versions-are-archived": archiveOwn,
      "lines-own-archiving-is-refused": archiveOwn,
      "lines-version-is-put": put,
      "lines-same-content-is-put-again": put,
      "lines-archived-line-is-put-again": put,
      "person-cancels-run": cancel,
    },
  };
}
