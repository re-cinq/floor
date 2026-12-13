# Definition of Done

> Per-cluster token: a cluster agent authenticates as its own cluster, not with the service token

**Strategy: `direct`** — The HTTP auth plugin (`apps/api/src/auth.ts`), route handlers (`apps/api/src/routes/clusters.ts`, `apps/api/src/routes/events.ts`), and Postgres-backed route fixture (`setupTestServer`) already exist, so the acceptance tests hit the real endpoints and Postgres directly and fail until cluster token minting, `CLUSTERS_TOO` scoping, and cluster-bound handlers are implemented.

The red bar is CI's to show (`test @floor/api` in `.github/workflows/ci.yml`), because this pod carries neither Postgres nor built workspace `dist` artifacts.

## Done when these pass

- [ ] **POST /clusters answers a token once, stores only its SHA-256 hash, and refuses a duplicate id with 409** — service caller creates a cluster row via `POST /clusters` `{id, tags}`, receives `{token}`, `clusters.token_hash` holds only its SHA-256 hex digest, and a second `POST /clusters` for the same id returns `409`.
  `apps/api/src/routes/cluster-tokens.acceptance.test.ts`

- [ ] **refuses a cluster token on starting or cancelling a run, putting an agent definition, creating a cluster, foreign posts, and every route outside the cluster scope** — a cluster token receives `403` on run start/cancel, `PUT /agent-definitions/{id}`, `POST /clusters`, non-`agent_definition.reported` or foreign-cluster `POST /events`, and every guarded route other than the six cluster-scoped routes.
  `apps/api/src/routes/cluster-tokens.acceptance.test.ts`

- [ ] **refuses a cluster token registering another id or tags beyond its own, and accepts its own id and allowed tags** — `PUT /clusters/{id}` returns `403` for another cluster id or any tag outside the cluster's created tags plus `cluster:<id>`, and `204` for its own id with allowed tags.
  `apps/api/src/routes/cluster-tokens.acceptance.test.ts`

- [ ] **cuts claim tags to the cluster's own, stamps claimed_by as cluster:<id>, and refuses ack or fail for another cluster's or waiting event** — `POST /events/claim` with a cluster token ignores spoofed extra tags and `x-worker-id`, records `claimed_by = cluster:<id>`, and `POST /events/{id}/ack` and `/fail` return `403` when the event is unclaimed or claimed by another cluster.
  `apps/api/src/routes/cluster-tokens.acceptance.test.ts`

- [ ] **runs the cluster agent happy path (register, claim, recipes, report holding, ack) with a cluster token while keeping the service token working** — end-to-end cluster agent loop using only its cluster token plus backward-compatible registration/claim/ack with `SERVICE_TOKEN`.
  `apps/api/src/routes/cluster-tokens.acceptance.test.ts`

## Facets

- [x] Add migration `0013_cluster_token_hash.sql` (and store support in `ClusterStore` / `MemoryClusterStore`) for `clusters.token_hash` and creating a cluster before it is first seen, returning `409` on duplicate id and checking tag bounds on register.
- [x] Tag bounds check on cluster register (own created tags + `cluster:<id>`) at the route, using `byTokenHash`.
- [x] Extend `apps/api/src/auth.ts` with `{kind: "cluster", clusterId, scope: ["cluster"]}` looked up by SHA-256 token hash, and export `CLUSTERS_TOO` (and multi-scope support for `POST /events`).
- [x] Add `POST /clusters` (service only) and scope `PUT /clusters/{id}` and `GET /agent-definitions/{id}/recipes` in `apps/api/src/routes/clusters.ts` to `CLUSTERS_TOO`, enforcing own `clusterId` and tag subset (+ `cluster:<id>`) on `PUT /clusters/{id}`.
- [x] Scope `POST /events/claim`, `POST /events/{id}/ack`, and `POST /events/{id}/fail` in `apps/api/src/routes/events.ts` to `CLUSTERS_TOO`, cut claim tags to the cluster's own, force `claimed_by = cluster:<id>`, require `claimedBy === cluster:<id>` on ack/fail, and restrict cluster `POST /events` to `agent_definition.reported` for its own `clusterId`.

## Out of scope

- Rotating or revoking an existing cluster token after creation.
- Updating `apps/cluster-agent` or `GET /station-runs/{id}/brief` scope (not among the routes opened to a cluster token by this ticket).
