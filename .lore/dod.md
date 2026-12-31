# Definition of Done

> `limitOf` lets 0, negative and fractional values through; limit 0 crashes `RecordsStore.list` on `records.at(-1)!` and others fail in SQL.

**Strategy: `direct`** — `GET /station-runs/{id}/records` (`apps/api/src/routes/station-runs.ts`) and `RecordTrail.list` (`packages/store/src/records.ts` and `packages/store/src/memory-records.ts`) already exist as direct entry points.

The red bar is CI's to show (this pod cannot run cross-package tests without a workspace `dist/` build, which is forbidden here, and `apps/api` requires Postgres on port 5433): the CI jobs that run these tests are `test @floor/api` and `test @floor/store`.

## Done when these pass

- [ ] **answers 400 and never 500 when limit is %s (`0`, `-1`, `2.5`, `abc`)** — `GET /station-runs/{id}/records?kind=log&limit=...` answers 400 for 0, negative, fractional, and non-numeric limits without reaching the store or returning 500
  `apps/api/src/routes/station-runs-limit.acceptance.test.ts`

- [ ] **answers 50 records by default, pages with a valid limit, and caps limit at 200** — `GET /station-runs/{id}/records` defaults to 50 records, pages forward with `limit` and `since`, and caps `limit` at 200
  `apps/api/src/routes/station-runs-limit.acceptance.test.ts`

- [ ] **returns an empty page with null nextCursor when limit is 0** — `RecordsStore.list` and `MemoryRecordTrail.list` return `{ items: [], nextCursor: null }` on an empty page instead of crashing on `records.at(-1)!`
  `packages/store/src/records-empty-page.acceptance.test.ts`

## Facets

- [x] In `apps/api/src/routes/station-runs.ts`, validate `query.limit` in `listRecords`/`limitOf` so any provided value that is not a positive integer answers 400 via `badRequest(toolkit, ...)` before calling `deps.records.list`, keeping default 50 and cap 200
- [ ] In `packages/store/src/records.ts` (`RecordsStore.list`) and `packages/store/src/memory-records.ts` (`MemoryRecordTrail.list`), guard `nextCursor` so an empty page (`records.length === 0`) returns `null` instead of indexing `records.at(-1)!`

## Out of scope

- Changing `limitOf` in `apps/api/src/routes/runs.ts` or `feedLimitOf` in `apps/api/src/routes/events.ts`
- Changing `sinceOf` or `kind` validation in `apps/api/src/routes/station-runs.ts`
