# Definition of Done

> The human-wait histogram bounds are 1 min, 10 min, 1 h, 8 h, 1 d, 3 d, which do not double; the run, visit and claim-latency histograms already do.

**Strategy: `direct`** — `HUMAN_WAIT_BOUNDS` in `packages/store/src/metrics-human-sql.ts` already feeds both `RunStore.metrics` (in-memory and Postgres) and the `GET /metrics` Prometheus renderer, so the acceptance test calls `GET /metrics` directly on both stores.

The red bar is CI's to show: this pod cannot build workspace `dist` entries (`@floor/store`, `@re-cinq/floor-assembly-lines`) and has no Postgres server on port 5433. The CI job that runs this test is `test @floor/api` (and `test @floor/store` for the store suite).

## Done when these pass

- [ ] **lists doubling le bounds from 60 seconds and counts a 90 second and a 25 hour wait in their buckets** — `GET /metrics` on both memory and Postgres stores emits `floor_human_wait_seconds_bucket` `le` bounds starting at `60`, doubling on each step to cover more than one day, and counts a 90 s wait in `le="120"`+ and a 25 h wait in `le="122880"`+
  `apps/api/src/routes/metrics-human-bounds.acceptance.test.ts`

## Facets

- [ ] Move or share `doublingBounds` so `packages/store/src/metrics-human-sql.ts` can call `doublingBounds(60, n)` (12 or 13 steps to cover ~3 days) without an import cycle with `metrics-sql.ts`, and remove the unused `MINUTE_SECONDS`..`THREE_DAYS_SECONDS` constants
- [ ] Update `packages/store/src/metrics-sql.test.ts` to assert `HUMAN_WAIT_BOUNDS[0]` is `60` and each following bound doubles the previous
- [ ] Update the hardcoded old `BOUNDS` in `packages/store/src/run-metrics-human.acceptance.test.ts` and `apps/api/src/routes/metrics-human.acceptance.test.ts` to match the new doubling bounds
- [ ] Update `website/src/content/docs/reference/metrics.md` if it lists the old upper bound (`72 h`) for `floor_human_wait_seconds`

## Out of scope

- Changing bounds for `floor_run_duration_seconds`, `floor_visit_duration_seconds`, or `floor_events_claim_latency_seconds` (already doubling)
- Changing which human visits `HUMAN_WAITS` counts or how `cancelled` visits are excluded
