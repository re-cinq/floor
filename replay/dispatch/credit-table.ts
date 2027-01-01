// From each rule of credit.maude to the step of the replay that does it. Every replay starts on a floor of its own.
import type { FloorBackend } from "../floor.js";
import { CreditReplay, type Visit } from "./credit-replay.js";

export function creditTable(backend: FloorBackend) {
  let replay: CreditReplay;

  const start = async () => {
    replay = await CreditReplay.open(backend);
  };

  const claims = () => replay.claim();
  const reports = (visit: Visit) => replay.reportOutOfCredit(visit);
  const holdEnds = () => replay.fiveMinutesPass();

  return {
    read: () => replay.read(),
    table: { start, "dispatch-worker-claims": claims, "dispatch-agent-reports-out-of-credit": reports, "dispatch-credit-hold-ends": holdEnds },
  };
}
