// The one rule of retention.maude is a pass of the loop thirty one days on.
import type { FloorBackend } from "../floor.js";
import { RetentionReplay } from "./retention-replay.js";

export function retentionTable(backend: FloorBackend) {
  let replay: RetentionReplay;

  const start = async () => {
    replay = await RetentionReplay.open(backend);
  };

  const eventsRetentionReapsSettledRun = () => replay.reap();

  return { read: () => replay.facts(), table: { start, "events-retention-reaps-settled-run": eventsRetentionReapsSettledRun } };
}
