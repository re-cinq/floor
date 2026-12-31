// From each rule of run-reads.maude to the step of the replay that does it.
import type { FloorBackend } from "../blobs/floor.js";
import { RunReadsReplay } from "./run-reads-replay.js";

export function runReadsTable(backend: FloorBackend) {
  let replay: RunReadsReplay;

  const start = async (listMatches: number[], listReadLeft: true[], listBadLimitLeft: true[]) => {
    replay = await RunReadsReplay.open(backend, listMatches[0]!, { listReadLeft, listBadLimitLeft });
  };

  const readPage = () => replay.readPage();
  const askBadLimit = () => replay.askBadLimit();

  return {
    read: () => replay.facts(),
    table: { start, "run-reads-caller-reads-page": readPage, "run-reads-caller-asks-limit-below-zero": askBadLimit },
  };
}
