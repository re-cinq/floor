# Definition of Done

> An id that names no visit gets an empty list, not 404. A non-UUID id reaches the uuid column of station_run_records and fails in SQL instead.

**Strategy: `direct`** — `GET /station-runs/{id}/records` already routes through `listRecords` in `apps/api/src/routes/station-runs.ts`, and `isUuid` is already imported there from `apps/api/src/routes/own-visit.ts`, so the acceptance test calls the real HTTP route directly.

The red bar is CI's to show (this pod has no workspace `dist/` build and no Postgres server on port 5433); the CI job that runs these tests is `test @floor/api` in `.github/workflows/ci.yml`.

## Done when these pass

- [ ] **answers 200 with an empty items list and null nextCursor for a non-UUID id and an absent UUID, while listing a real visit's records** — verifies `GET /station-runs/not-a-uuid/records?kind=log` and an absent UUID both answer HTTP 200 with `{ items: [], nextCursor: null }`, while a real visit still lists its appended records
  `apps/api/src/routes/station-runs-records-bad-id.acceptance.test.ts`

## Facets

- [x] In `apps/api/src/routes/station-runs.ts` (`listRecords`), return `{ items: [], nextCursor: null }` when `!isUuid(visitId)` after `refusalForVisit` and `recordsQuerySchema` parsing, without calling `deps.records.list`.
- [x] Keep missing/invalid `kind`, visit-token 403 refusal, and invalid query 400 checks before the `isUuid` short-circuit, and verify `station-runs.test.ts` and `bad-requests.test.ts` stay green.

## Out of scope

- Changing `POST /station-runs/{id}/records` or `MemoryRecordTrail` behaviour.
- Changing `GET /station-runs/{id}` (which already checks `isUuid` and answers 404).
