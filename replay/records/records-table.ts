// From the read rule of records.maude to the step of the replay that does it.
import type { FloorBackend } from "../blobs/floor.js";
import { RecordsReplay } from "./records-replay.js";

export function recordsTable(backend: FloorBackend) {
  let replay: RecordsReplay;

  const start = async (visit: unknown[], recordOf: unknown[], recordsZeroLimitLeft: true[]) => {
    replay = await RecordsReplay.open(backend, { visit, recordOf, recordsZeroLimitLeft });
  };

  const readWithZeroLimit = () => replay.read();

  return {
    read: () => replay.facts(),
    table: { start, "records-caller-reads-with-limit-zero": readWithZeroLimit },
  };
}
