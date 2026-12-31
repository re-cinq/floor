// From each rule that fires in reported-holding.maude to the step of the replay that does it.
import type { ReportedBody } from "./holding-facts.js";
import { HoldingReplay, type ReportLeft, type SeenAt } from "./holding-replay.js";

export function holdingTable() {
  let replay: HoldingReplay;

  const start = async (now: number[], cluster: SeenAt[], unknownBodyReportLeft: ReportLeft[]) => {
    replay = await HoldingReplay.open(now[0]!, cluster, unknownBodyReportLeft);
  };

  const reporting = (body: ReportedBody) => (cluster: string) => replay.report(cluster, body);
  const claim = (cluster: string) => replay.claim(cluster);
  const apply = (cluster: string, version: number) => replay.apply(cluster, version);
  const fail = (cluster: string, version: number) => replay.fail(cluster, version);
  const register = (cluster: string, time: number) => replay.register(cluster, time);

  return {
    read: () => replay.read(),
    table: {
      start,
      "distribution-cluster-reports-unknown-body": reporting("valid"),
      "distribution-cluster-reports-invalid-body": reporting("invalid"),
      "distribution-cluster-claims-change": claim,
      "distribution-cluster-applies-latest": apply,
      "distribution-change-fails": fail,
      "cluster-agent-registers": register,
    },
  };
}
