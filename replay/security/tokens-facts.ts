// What the floor and the newest brief hold of the visit, said as the facts of the model. A visit token is good while a route takes it, a gateway token until its `exp`, which has to last as long as the visit token does.
import type { Visit } from "@floor/store";
import { partsOf } from "../../apps/api/src/gateway-test-keys.js";
import { modelOutcome, producedItems } from "../agent-pods/walk-facts.js";
import { call, type ReplayedFloor } from "../floor.js";

export type ModelVisit = { stationRun: [string, string, number] };

export interface BriefTokens {
  visit: string;
  gateway: string | undefined;
}

export interface Seen {
  floor: ReplayedFloor;
  runId: string;
  replayed: ModelVisit;
  /** What the newest brief of each visit carried. */
  tokens: Map<string, BriefTokens>;
}

const VISIT_STATES: Record<string, string> = { success: "succeeded", failed: "failed" };

const MS_PER_SECOND = 1000;
const UNAUTHORIZED = 401;

/** The second of its three parts is the expiry, in epoch seconds. */
export const visitExpiryOf = (token: string) => new Date(Number(token.split(".")[1]) * MS_PER_SECOND);

export async function factsOf({ floor, runId, replayed, tokens }: Seen) {
  const { runs, records, config } = floor;
  const [run, visits] = await Promise.all([runs.get(runId), runs.visits(runId)]);
  const [runName] = replayed.stationRun;
  const named = ({ nodeId, iteration }: Visit): ModelVisit => ({ stationRun: [runName, nodeId, iteration] });
  const held = await Promise.all(visits.map(async (visit) => ({ visit, fallback: await records.latest(visit.id, "fallback"), signed: tokens.get(visit.id) })));
  const facts = await Promise.all(held.flatMap(({ visit, signed }) => (signed ? [tokenFacts(floor, visit, signed)] : [])));

  return {
    visitToken: facts.map(({ visit, standing }) => [named(visit), standing]),
    gatewayToken: facts.flatMap(({ visit, gateway }) => (gateway ? [[named(visit), gateway]] : [])),
    deadlineBeyondToken: facts.filter(({ outlived }) => outlived).map(({ visit }) => named(visit)),
    run: [[runName, "sample", run?.outcome ? { settled: modelOutcome(run.outcome) } : "open"]],
    visit: visits.map((visit) => [named(visit), visit.report ? VISIT_STATES[visit.report.outcome]! : "open"]),
    producedItem: producedItems(visits, named),
    fallbackRan: held.filter(({ fallback }) => fallback).map(({ visit }) => named(visit)),
    signingKey: config.gatewayKeys.signing ? [true] : [],
  };
}

async function tokenFacts(floor: ReplayedFloor, visit: Visit, signed: BriefTokens) {
  const { statusCode } = await call(floor, { method: "GET", url: `/station-runs/${visit.id}/records?kind=turn` }, signed.visit);
  const visitGood = statusCode !== UNAUTHORIZED;
  const lastNeeded = visitGood ? visitExpiryOf(signed.visit) : floor.now();
  const standingUntil = (token: string) => ((partsOf(token).claims.exp as number) * MS_PER_SECOND < lastNeeded.getTime() ? "expired" : "good");

  return {
    visit,
    standing: visitGood ? "good" : "expired",
    gateway: signed.gateway ? standingUntil(signed.gateway) : undefined,
    outlived: visit.deadline! > visitExpiryOf(signed.visit),
  };
}
