// The cost rollups in memory, for runs with no database: its behaviour mirrors the SQL in costs.ts and changes with it.

import { compareText } from "./memory-collation.js";
import { costOfRun, type CostLedger, type CostsFilter, type CostsGroupBy, type CostsRow } from "./costs.js";
import { billingModeOf, modelCostRows, rollup, unpricedOf, visitCostRows } from "./memory-cost-fold.js";
import type { MemoryDefinitionState } from "./memory-definitions.js";
import type { StoredVisit } from "./memory-open-visit.js";
import type { MemoryRecordState } from "./memory-records.js";
import { storedRunOf, type MemoryRunState, type StoredRun } from "./memory-run-state.js";
import type { StationRunRecord } from "./records.js";
import { canonicalRepo } from "./repo-name.js";

/** What the fold reads: the visits and runs, the llm_call and init records of each visit, and the station versions that name a visit's station id. */
export interface MemoryCostLedgerDeps {
  runs: MemoryRunState;
  records: MemoryRecordState;
  definitions: MemoryDefinitionState;
}

export class MemoryCostLedger implements CostLedger {
  constructor(private readonly deps: MemoryCostLedgerDeps) {}

  async summary(filter: CostsFilter, groupBy: CostsGroupBy): Promise<CostsRow[]> {
    const { runs, records, definitions } = this.deps;
    const trails = trailsByVisit(records);
    const stationIds = stationIdsByHash(definitions);
    const costRowsOf = groupBy === "model" ? modelCostRows : visitCostRows;
    const costs = scopedVisits(runs, stationIds)
      .filter((scoped) => isKept(filter, scoped))
      .flatMap((scoped) => {
        const trail = trails.get(scoped.visit.id) ?? [];
        const billingMode = billingModeOf(trail);
        const unpriced = unpricedOf(trail);

        return costRowsOf(trail).map((row) => ({ key: groupKeyOf(groupBy, { ...scoped, model: row.model, billingMode }), visit: scoped.visit, row, unpriced }));
      });

    return [...bucketBy(costs, ({ key }) => key)].sort(byKey).map(([key, grouped]) => rollup(key, grouped));
  }

  async ofRun(runId: string): Promise<CostsRow | null> {
    return costOfRun(await this.summary({ runId }, "run"));
  }
}

interface ScopedVisit {
  visit: StoredVisit;
  stored: StoredRun;
  stationId: string | null;
}

interface KeyParts extends ScopedVisit {
  model: string | null;
  billingMode: string;
}

const DAY_LENGTH = 10;

export function trailsByVisit(state: MemoryRecordState): Map<string, StationRunRecord[]> {
  const trails = new Map<string, StationRunRecord[]>();

  for (const record of [...state.trails.values()].flat()) trails.set(record.visitId, [...(trails.get(record.visitId) ?? []), record]);

  return trails;
}

function stationIdsByHash(state: MemoryDefinitionState): Map<string, string> {
  const stations = [...state.histories.values()].flat().filter(({ kind }) => kind === "station");

  return new Map(stations.reverse().map(({ hash, id }) => [hash, id]));
}

/** One row a visit joined to its run, and the id of the station version it ran. */
function scopedVisits(runs: MemoryRunState, stationIds: Map<string, string>): ScopedVisit[] {
  return runs.visits.map((visit) => ({ visit, stored: storedRunOf(runs, visit.runId), stationId: stationIds.get(visit.stationHash ?? "") ?? null }));
}

function isKept(filter: CostsFilter, { visit, stored, stationId }: ScopedVisit): boolean {
  const { run } = stored;
  const wantedRepo = filter.repo === undefined ? undefined : canonicalRepo(filter.repo);

  return [
    isWanted(filter.runId, run.id),
    isWanted(wantedRepo, run.repo),
    isWanted(filter.lineId, run.lineId),
    isWanted(filter.station, stationId),
    filter.since === undefined || visit.openedAt >= filter.since,
    filter.until === undefined || visit.openedAt < filter.until,
  ].every(Boolean);
}

/** A filter left undefined asks for everything. */
function isWanted(wanted: string | undefined, actual: string | null): boolean {
  return wanted === undefined || wanted === actual;
}

function groupKeyOf(groupBy: CostsGroupBy, { visit, stored, stationId, model, billingMode }: KeyParts): string | null {
  const keys: Record<CostsGroupBy, string | null> = {
    day: dayOf(visit.openedAt),
    line: stored.run.lineId,
    station: stationId,
    model: model ?? visit.agentSettings?.model ?? null,
    run: stored.run.id,
    billing_mode: billingMode,
  };

  return keys[groupBy];
}

function dayOf(moment: Date): string {
  return moment.toISOString().slice(0, DAY_LENGTH);
}

function bucketBy<Row>(rows: Row[], keyOf: (row: Row) => string | null): Map<string | null, Row[]> {
  const buckets = new Map<string | null, Row[]>();

  for (const row of rows) buckets.set(keyOf(row), [...(buckets.get(keyOf(row)) ?? []), row]);

  return buckets;
}

/** Postgres's `order by key collate "C"`: by code point, nulls last. */
function byKey([first]: [string | null, unknown], [second]: [string | null, unknown]): number {
  if (first === null) return 1;
  if (second === null) return -1;

  return compareText(first, second);
}
