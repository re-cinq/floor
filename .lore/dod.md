# Definition of Done

> Metric: floor_loop_backs_total / floor_loop_limit_hits_total
>
> - `floor_loop_backs_total`, labels `line_id`, `from_node_id`, `to_node_id`. One per visit with `iteration > 1` (the visits `floor_visit_retries_total` counts): `to_node_id` is its node, `from_node_id` the node of the visit in the same run with the latest `finished_at` at or before its `opened_at`. A node looping to itself counts, with `from_node_id = to_node_id`. Cancelled visits are left out.
> - `floor_loop_limit_hits_total`, labels `line_id`, `node_id`. One per run that settled with outcome `iteration_max` (a spent `iteration_max` or `unattended_max`; see `packages/assembly-lines/src/walk-budget.ts`). `node_id` is the source of the edge whose budget was spent: the node of the run's last finished visit.

**Strategy: `direct`** — `seriesSnapshot` (`packages/store/src/metrics-sql.ts`), `countQuantities` (`packages/store/src/memory-run-metrics.ts`), and `renderMetrics` (`apps/api/src/routes/metrics.ts`) already expose `RunMetrics` series on `GET /metrics` and share the `describeOnEachStore` harness. Note: in this pod only `packages/store` runs against the memory store (`apps/api` vitest globalSetup requires Postgres on `:5433`), so CI's `test @floor/store` and `test @floor/api` jobs prove the Postgres store and `GET /metrics` red/green bars.

## Done when these pass

- [ ] **counts floor_loop_backs_total for implement -> validate -> implement -> validate and self-loops, leaving out cancelled visits** — pins `RunMetrics.loopBacks` over both stores with `from_node_id` resolved from the latest finished visit at or before `opened_at`, including self-loops and excluding cancelled visits
  `packages/store/src/run-metrics-loop.acceptance.test.ts`
- [ ] **counts floor_loop_limit_hits_total once per run settled as iteration_max, keyed by its last finished visit node** — pins `RunMetrics.loopLimitHits` over both stores for `iterationMax` and `unattendedMax` halts while ignoring non-`iteration_max` runs
  `packages/store/src/run-metrics-loop.acceptance.test.ts`
- [ ] **exposes floor_loop_backs_total and floor_loop_limit_hits_total as gauges in Prometheus text on memory and postgres** — pins exact Prometheus `# TYPE ... gauge` headers and sample lines on `GET /metrics` over both stores
  `apps/api/src/routes/metrics-loop.acceptance.test.ts`

## Facets

- [x] Add `loopBacks: CountSeries[]` and `loopLimitHits: CountSeries[]` to `RunMetrics`, and implement one grouped SQL query per series in `seriesSnapshot` (`packages/store/src/metrics-sql.ts`) leaving out cancelled visits (`outcome = 'cancelled'`)
- [x] Implement the pure in-memory counterparts for `loopBacks` and `loopLimitHits` in `countQuantities` (`packages/store/src/memory-run-metrics.ts`), sorted by code point to match Postgres `collate "C"`
- [x] Render `floor_loop_backs_total` and `floor_loop_limit_hits_total` as `gauge` series in `apps/api/src/routes/metrics.ts`
- [x] List `floor_loop_backs_total` and `floor_loop_limit_hits_total` with their labels on `website/src/content/docs/reference/metrics.md`

## Out of scope

- Changing `floor_visit_model_escalations_total` label names (`line`/`station`)
- Adding per-run loops or changing `walk-budget.ts` transition logic
