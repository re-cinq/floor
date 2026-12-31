// What the floor and the newest brief hold of the visit, said as the facts of the model. A visit token is good while a route takes it, a gateway token until its `exp`, which has to last as long as the visit token does. Left out: the walk's counts, which are stored nowhere, and the produced items and the arrived starts, which no token rule changes.
import { partsOf } from "../../apps/api/src/gateway-test-keys.js";
import { call, type ReplayedFloor } from "../floor.js";

export type ModelVisit = { stationRun: [string, string, number] };

export interface BriefTokens {
  visit: string;
  gateway: string;
}

export interface Seen {
  floor: ReplayedFloor;
  runId: string;
  visitId: string;
  replayed: ModelVisit;
  tokens: BriefTokens | undefined;
}

const MS_PER_SECOND = 1000;
const UNAUTHORIZED = 401;

/** The second of its three parts is the expiry, in epoch seconds. */
export const visitExpiryOf = (token: string) => new Date(Number(token.split(".")[1]) * MS_PER_SECOND);

export async function factsOf(seen: Seen) {
  const { floor, runId, visitId, replayed } = seen;
  const { runs, records, config } = floor;
  const [run, visit, fallback] = await Promise.all([runs.get(runId), runs.visit(visitId), records.latest(visitId, "fallback")]);
  const [runName] = replayed.stationRun;
  const { gatewayKeys } = config;

  return {
    ...(await tokenFacts(seen, visit!.deadline!)),
    run: [[runName, "sample", run?.outcome ? { settled: run.outcome } : "open"]],
    visit: [[replayed, visit!.report ? visit!.report.outcome : "open"]],
    fallbackRan: fallback ? [replayed] : [],
    signingKey: gatewayKeys.signing ? [true] : [],
  };
}

async function tokenFacts({ floor, visitId, replayed, tokens }: Seen, deadline: Date) {
  if (!tokens) return { visitToken: [], gatewayToken: [], deadlineBeyondToken: [] };
  const { statusCode } = await call(floor, { method: "GET", url: `/station-runs/${visitId}/records?kind=turn` }, tokens.visit);
  const gatewayExpiry = (partsOf(tokens.gateway).claims.exp as number) * MS_PER_SECOND;
  const visitGood = statusCode !== UNAUTHORIZED;
  const lastNeeded = visitGood ? visitExpiryOf(tokens.visit) : floor.now();

  return {
    visitToken: [[replayed, visitGood ? "good" : "expired"]],
    gatewayToken: [[replayed, gatewayExpiry < lastNeeded.getTime() ? "expired" : "good"]],
    deadlineBeyondToken: deadline > visitExpiryOf(tokens.visit) ? [replayed] : [],
  };
}
