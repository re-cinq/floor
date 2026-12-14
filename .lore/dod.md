# Definition of Done

> **Metric:** `floor_human_wait_seconds`, a histogram, labels `line_id`, `node_id`.
> **Each sample:** one finished visit of a station whose kind is `human`, outcome not `cancelled`: `finished_at - opened_at` in seconds.
> **Buckets:** `le` 60, 600, 3600, 28800, 86400, 259200 (1 min, 10 min, 1 h, 8 h, 24 h, 72 h) and `+Inf`.

**Strategy: `direct`** — `RunStore.metrics` (`packages/store/src/metrics-sql.ts` and `packages/store/src/memory-run-store.ts`) already computes snapshot histograms and `GET /metrics` (`apps/api/src/routes/metrics.ts`) renders them in Prometheus text format.

The red bar is CI's to show (this pod has no built workspace `dist/` artifacts and no Postgres instance on port 5433); CI job `test @floor/api` runs `npm run build` followed by `FLOOR_TEST_PG=1 npm run test -w @floor/api`.

## Done when these pass

- [x] **serves floor_human_wait_seconds histogram over finished non-cancelled human visits on memory and postgres** — seeds a 20-minute (1200 s) and a 25-hour (90000 s) answered human visit on `review-loop`/`approve`, a finished agent visit, a cancelled human visit, and an open human visit, and asserts the exact `# TYPE floor_human_wait_seconds histogram`, cumulative bucket counts (`60`, `600`, `3600`, `28800`, `86400`, `259200`, `+Inf`), `_sum` (`91200`), and `_count` (`2`) on `GET /metrics` for both stores
  `apps/api/src/routes/metrics-human-wait.acceptance.test.ts`

## Facets

- [x] Add `HUMAN_WAIT_BOUNDS` (`[60, 600, 3600, 28800, 86400, 259200]`) and the grouped SQL query for finished, non-cancelled `human` station visits (`distinct on (hash)` for station definitions) to `seriesSnapshot` and `RunMetrics` in `packages/store/src/metrics-sql.ts`
- [x] Add the matching memory-store histogram function in `packages/store/src/memory-run-histograms.ts` and wire it into `MemoryRunStore.metrics` in `packages/store/src/memory-run-store.ts`
- [x] Render `floor_human_wait_seconds` via `histogramLines` in `apps/api/src/routes/metrics.ts`
- [x] Document `floor_human_wait_seconds` in `website/src/content/docs/reference/metrics.md`
- [x] Link the store test `packages/store/src/run-metrics-human-wait.test.ts` from the metrics docs page statement (no spec anchor exists yet)

## Out of scope

- Other metrics from the sibling convention set (`#150`, `#151`, `#153`)
- Changing label names on existing metrics such as `floor_visit_model_escalations_total`
- Per-run loops or per-process counters outside `seriesSnapshot`

- Note: the implementation landed on main via #429; this branch keeps only its own tests.
- [x] CI repair: type the store test's harness via `needs`, dedupe fixture, docs link as GitHub URL
