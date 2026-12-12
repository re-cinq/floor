# Definition of Done

> **Metric:** `floor_visit_model_escalations_total`. Counter, labels `line`, `station`, `from_model`, `to_model`. **Recorded when:** A visit is retried on another model. **Done when:** the series appears on the service's `/metrics`, and a test asserts its Prometheus text for a seeded event.

**Strategy: `direct`** — `POST /station-runs/:id/sink` already appends a `fallback` record (`{ model, fallback, exitCode }`) to `station_run_records` when a visit retries on `modelFallback`, and `GET /metrics` already renders `RunMetrics` as Prometheus text; only the metric query and `/metrics` rendering are missing.

The red bar is CI's to show (`test @floor/api` in `.github/workflows/ci.yml`), because this pod has neither Postgres nor built workspace `dist/` artifacts (running a workspace build is disallowed here, and `apps/api` tests require Postgres on port 5433).

## Done when these pass

- [ ] **exposes floor_visit_model_escalations_total with line, station, from_model and to_model labels for a seeded fallback event** — seeds a model fallback via `POST /station-runs/:id/sink` and asserts the Prometheus sample line on `GET /metrics`
  `apps/api/src/routes/metrics-model-escalations.acceptance.test.ts`

- [ ] **accumulates repeated fallbacks and emits no series for visits without a model retry** — seeds two fallback events and one non-fallback failure and asserts the count is 2 with no non-fallback series
  `apps/api/src/routes/metrics-model-escalations.acceptance.test.ts`

## Facets

- [ ] Add `visitModelEscalations: CountSeries[]` (or equivalent) to `RunMetrics` in `packages/store/src/metrics-sql.ts`, querying `station_run_records` (`kind = 'fallback'`) joined to `station_runs` and `assembly_runs` for `line`, `station`, `from_model`, `to_model`, ordered by code point.
- [ ] Mirror the count in `MemoryRunStore.metrics` (`packages/store/src/memory-run-store.ts` / `packages/store/src/memory-run-metrics.ts`) so `RunMetrics` stays aligned across Postgres and memory stores.
- [ ] Emit `floor_visit_model_escalations_total` in `apps/api/src/routes/metrics.ts` and document it in `website/src/content/docs/reference/metrics.md`.

## Out of scope

- Escalations to a human station (only model-to-model retry via `fallback` records is recorded by this metric).
- Altering existing `floor_visit_*` metrics' `line_id` / `node_id` label names.
