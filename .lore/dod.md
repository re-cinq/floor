# Definition of Done

> The queue-wait metric scans the whole events table on every scrape and saturates the database

**Strategy: `direct`** — Seams already exist at `runMetricsSnapshot` (`packages/store/src/metrics-sql.ts`) and `createPool` (`packages/store/src/pg.ts`).

The red bar is CI's to show because this pod has no Postgres server or Docker daemon; the `test @floor/store` job in `.github/workflows/ci.yml` runs these Postgres acceptance tests (`FLOOR_TEST_PG=1 npm run test -w @floor/store`).

## Done when these pass

- [x] **reads recent acked claim latencies without sequentially scanning older rows in events** — ensures `runMetricsSnapshot` computes `claimLatencies` without performing a sequential scan over older `events` rows (e.g., via a partial index on `claimed_at` and a recent window on `ACKED_EVENTS`, or a rollup/cached snapshot).
  `packages/store/src/metrics-sql.claim-latency.acceptance.test.ts`

- [x] **sets a Postgres statement_timeout no longer than 30 seconds by default** — ensures `createPool` configures a server-side `statement_timeout` on Postgres connections no longer than the client's 30s request timeout (`REQUEST_TIMEOUT_MS`), so abandoned or slow queries stop on the database instead of running indefinitely.
  `packages/store/src/pg.statement-timeout.acceptance.test.ts`

## Facets

- [x] Add a Postgres migration adding an index on `events (claimed_at)` (for example a partial index `where acked_at is not null and claimed_at is not null`) and bound `ACKED_EVENTS` in `packages/store/src/metrics-sql.ts` to a recent window relative to `now` (and mirror the window in `packages/store/src/memory-run-histograms.ts` if needed by parity).
- [x] Set a default `statement_timeout` (greater than `0` and at most `30_000` ms, overridable via `options`) in `createPool` (`packages/store/src/pg.ts`) so reads terminate on Postgres when they exceed the caller's timeout.
- [x] Verify existing metrics and retention tests stay green and update `website/src/content/docs/reference/metrics.md` if `floor_events_claim_latency_seconds` changes to a recent window.

## Out of scope

- Coalescing concurrent `/metrics` scrapes (`sharedRead` in `apps/api/src/routes/metrics.ts`) and single-pass `width_bucket` histograms (`packages/store/src/metrics-sql.ts`), already shipped in PR #77 (`62cffb6d`).
- Filtering `CostsStore.summary` by scoped visits first (`packages/store/src/costs.ts`), already shipped in PR #79 (`b61db57a`).
- Changing the documented 30-day settled-run event retention rule or its exemptions (`internal.*` and `run_id is null`) in `packages/store/src/events-retention.ts` and `docs/assembly_run_storage.md`.
