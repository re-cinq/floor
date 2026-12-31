// What a visit's report sets off beyond the visit itself: letting its worker go, raising a missing cost, pausing the queue when a provider is out of credit.

import { enforce } from "@re-cinq/floor-assembly-lines";
import type { EventQueue } from "./events.js";
import { CREDIT_PAUSE_MS, isProviderOutOfCredit } from "./provider-credit.js";
import type { RecordTrail } from "./records.js";
import { aboutRun } from "./run-args.js";
import type { Report, Run, Visit } from "./types.js";

export interface ReportEffects {
  events: EventQueue;
  records: RecordTrail;
  now: Date;
  visit: Visit;
  report: Report;
  runById: (runId: string) => Promise<Run | null>;
}

export async function runReportEffects(effects: ReportEffects): Promise<void> {
  await releaseWorker(effects);
  await noteMissingCost({ ...effects, visits: [effects.visit] });
  await pauseAgentDispatchesWhenOutOfCredit(effects);
}

// docs/assembly_run_storage.md, "Dispatch": a provider out of credit fails every visit at once, so the queue waits. The gate is the rows' own not_before, which a restart keeps.
async function pauseAgentDispatchesWhenOutOfCredit({ events, visit, report, now }: ReportEffects): Promise<void> {
  if (!visit.agentDefinitionHash || !isProviderOutOfCredit(report)) return;

  await events.deferPendingAgentDispatches(new Date(now.getTime() + CREDIT_PAUSE_MS));
}

export interface EndedVisits extends Pick<ReportEffects, "events" | "records" | "runById"> {
  /** Visits of one run. */
  visits: Visit[];
}

// docs/assembly_run_storage.md, "Costs": an agent visit that ends with nothing priced is an anomaly, never a failure of the visit. Deduplicated, so a replayed report raises it once.
export async function noteMissingCost({ events, records, visits, runById }: EndedVisits): Promise<void> {
  const unpriced = await unpricedAgentVisits(records, visits);

  if (unpriced.length === 0) return;

  const run = await runById(unpriced[0]!.runId);

  enforce(run, `no run "${unpriced[0]!.runId}"`);

  for (const visit of unpriced) {
    await events.enqueue({
      name: "internal.cost.missing",
      payload: { ...aboutRun(run), visitId: visit.id, nodeId: visit.nodeId },
      dedupeKey: `internal.cost.missing:${visit.id}`,
      runId: visit.runId,
    });
  }
}

async function unpricedAgentVisits(records: RecordTrail, visits: Visit[]): Promise<Visit[]> {
  const agentVisits = visits.filter((visit) => visit.agentDefinitionHash);

  if (agentVisits.length === 0) return [];
  const priced = await records.pricedVisitIds(agentVisits.map((visit) => visit.id));

  return agentVisits.filter((visit) => !priced.has(visit.id));
}

// A worker that claimed the dispatch holds something for this visit (a pod, a secret); the visit being done, it is told to let go. Deduplicated, so a replayed report tells it once.
async function releaseWorker({ events, visit }: ReportEffects): Promise<void> {
  const tags = await events.claimedDispatchTags(visit);

  if (!tags) return;

  await events.enqueue({
    name: "station_run.abort",
    payload: { visitId: visit.id },
    dedupeKey: `station_run.abort:${visit.id}`,
    tags,
    runId: visit.runId,
  });
}
