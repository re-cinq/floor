# Definition of Done

> Each api pod keeps the numbers it read for `/metrics` for 60 s and answers every scrape in that time from them. The first scrape after 60 s reads them again.

**Strategy: `direct`** — `buildServer(deps, holdsLease)` and `memoryDeps(createMemoryStores({ now }), config)` already expose an in-process HTTP seam with a controllable `deps.now()` clock and an observable `deps.runs.metrics` call.

## Done when these pass

- [ ] **reads the store once for two scrapes 10 s apart and returns identical text except floor_metrics_age_seconds** — caches the store snapshot for scrapes under 60 s and serves `floor_metrics_age_seconds` as 0 then 10
  `apps/api/src/routes/metrics-cache.acceptance.test.ts`
- [ ] **omits a visit finished between scrapes 10 s apart from the second scrape, then reads again 61 s after the first and counts it** — serves the kept snapshot until 60 s have elapsed and refreshes from the store after 60 s
  `apps/api/src/routes/metrics-cache.acceptance.test.ts`
- [ ] **answers the error when the first read fails and reads the store again on a scrape 1 s later** — does not keep a failed snapshot read and resets age to 0 on the next successful read
  `apps/api/src/routes/metrics-cache.acceptance.test.ts`
- [ ] **reads the store once when two scrapes arrive while the read is still running** — coalesces concurrent scrapes onto a single in-flight store read with age 0
  `apps/api/src/routes/metrics-cache.acceptance.test.ts`
- [ ] **reports floor_loop_holds_lease 1 on a scrape 10 s later after gaining the lease without re-reading the store** — evaluates `readiness.holdsLease()` fresh per scrape outside the kept store snapshot
  `apps/api/src/routes/metrics-cache.acceptance.test.ts`

## Facets

- [ ] Separate store-derived numbers from `readiness.holdsLease()` so `floor_loop_holds_lease` is read on every scrape while store data is snapshot-cached.
- [ ] Cache the store snapshot with its `deps.now()` read timestamp behind a 60 s constant in `apps/api/src/routes/metrics.ts`, reusing it when `< 60 s` old, coalescing concurrent misses via `sharedRead`, and never keeping failed reads.
- [ ] Render the `floor_metrics_age_seconds` gauge from `deps.now()` minus the snapshot's read timestamp on each scrape.
- [ ] Update the top comment in `apps/api/src/routes/metrics.ts` and `website/src/content/docs/reference/metrics.md` to document the 60 s per-pod cache (removing "each api replica answers the same") and `floor_metrics_age_seconds`.

## Out of scope

- Changing how any existing metric series is queried, labelled, or calculated in Postgres or memory stores.
- Exposing the 60 s cache duration as a configuration setting or environment variable.
- Adding running totals, sliding windows, or persisted metric aggregates.
