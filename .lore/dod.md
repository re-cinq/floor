# Definition of Done

> A cluster token acking or failing an unknown id answers 403 instead of 204; an ack or fail naming no worker is not guarded against a taken-over claim.

**Strategy: `direct`** — The HTTP routes `POST /events/claim`, `POST /events/{id}/ack`, and `POST /events/{id}/fail` in `apps/api/src/routes/events.ts` are already exposed through the Hapi server seam (`setupTestServer()`), and `EventStore` already guards updates via `mayBeChangedBy` when `holderOf(request)` supplies the caller identity.

The red bar is CI's to show (CI job `test @floor/api` in `.github/workflows/ci.yml`), because this pod has neither Postgres nor built workspace `dist/` outputs and workspace builds are disallowed here.

## Done when these pass

- [x] **leaves a dispatch taken over by worker-b unchanged when the former address acks or fails without x-worker-id** — a service-token ack or fail without `x-worker-id` from the former holder's remote address after another worker took over answers 204 and leaves the event unchanged
  `apps/api/src/routes/events-late-calls.acceptance.test.ts`

- [x] **answers 204 when a cluster token acks or fails an event id the floor does not have** — a cluster token acking or failing an unknown event id answers 204 instead of 403
  `apps/api/src/routes/events-late-calls.acceptance.test.ts`

- [x] **answers 403 and leaves the event unchanged when a cluster token acks or fails an event last claimed by another cluster** — a cluster token acking or failing an event last claimed by a different cluster continues to answer 403 without modifying the event
  `apps/api/src/routes/events-late-calls.acceptance.test.ts`

## Facets

- [x] Update `holderOf(request)` in `apps/api/src/routes/events.ts` so a service-token request without `x-worker-id` resolves to `request.info.remoteAddress` (matching `claimScopeOf`), keeping unnamed former-holder acks and fails from altering a taken-over claim.
- [x] Update `foreignClaim` in `apps/api/src/routes/events.ts` so a cluster-token ack or fail on an event id that does not exist returns `null` (answering 204) while still returning 403 when the event exists and was not last claimed by that cluster.

## Out of scope

- Changing store-level `EventStore` / `MemoryEventStore` `mayBeChangedBy` semantics when `claimedBy` is `undefined` (already tested in `packages/store/src/events-former-holder.test.ts` and `packages/store/src/events-settled.test.ts`).
- Claim renewal timeout behaviour for non-renewing workers (`HOLE dispatch:L4` in `specs/open-findings.txt`) or `specs/open-findings.txt` / `replay/` updates unless CI requires them separately.
- [x] Unnamed service-token ack/fail settles as its remote address unless it names the sole cluster itself (a cluster that took over the claim is not borrowed).
- [x] Split `holderOf` so `unnamedHolder` carries the unnamed branch (lint complexity 6).
