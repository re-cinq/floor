// The one rule of follow-ups.maude is the enqueue the report was held at.
import type { FloorBackend } from "../floor.js";
import { FollowUpsReplay } from "./follow-ups-replay.js";

export function followUpsTable(backend: FloorBackend) {
  let replay: FollowUpsReplay;

  const start = async () => {
    replay = await FollowUpsReplay.open(backend);
  };

  const eventsReportEnqueuesFollowUp = () => replay.enqueueFollowUp();

  return { read: () => replay.facts(), table: { start, "events-report-enqueues-follow-up": eventsReportEnqueuesFollowUp } };
}
