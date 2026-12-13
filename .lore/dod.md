# Definition of Done

> Remove a cluster: DELETE /clusters/{id} — After delete, the cluster's token gets 401 on every route. A new agent-definition version writes no event for the removed cluster. Its holdings rows are gone.

**Strategy: `direct`** — `apps/api/src/routes/clusters.ts`, `packages/store/src/clusters.ts`, and `packages/store/src/memory-clusters.ts` already expose the HTTP routes and `ClusterRegistry` boundary.

The red bar is CI's to show (no Postgres or built workspace packages in this pod); the `test @floor/api` job runs these acceptance tests against Postgres.

## Done when these pass

- [ ] **DELETE /clusters/{id} removes the cluster for a service token, answers 404 when unknown, refuses a cluster token, stops the cluster token with 401 on every route without recreating the cluster, and lets the service token register it again** — verifies service-only auth, 204/404 responses, 401 across every guarded route for the deleted cluster's token, no self-recreation, and service-token re-registration.
  `apps/api/src/routes/cluster-delete.acceptance.test.ts`
- [ ] **DELETE /clusters/{id} drops pending agent_definition.changed events for the removed cluster, writes no event for new versions, and excludes it from presence** — verifies pending `agent_definition.changed` events tagged `cluster:<id>` are dropped, subsequent definition updates write no event for the deleted cluster, and `GET /agent-definitions/presence` omits it while keeping remaining clusters intact.
  `apps/api/src/routes/cluster-delete.acceptance.test.ts`
- [ ] **DELETE /clusters/{id} removes the deleted cluster's holdings rows while leaving other clusters' holdings intact** — verifies `cluster_agent_definitions` rows for the deleted cluster are removed (via cascade) and absent from `GET /agent-definitions/{id}/clusters`.
  `apps/api/src/routes/cluster-delete.acceptance.test.ts`

## Facets

- [ ] Add `remove` (or `delete`) to `ClusterRegistry`, `ClusterStore`, and `MemoryClusterStore`: delete the `clusters` row (cascading/clearing `cluster_agent_definitions`), drop pending `agent_definition.changed` events tagged `cluster:<id>`, and return whether a row existed; cover every criterion in `packages/store/src/clusters.test.ts` with `describeOnEachStore`.
- [ ] Add service-only `DELETE /clusters/{id}` in `apps/api/src/routes/clusters.ts` returning `204` when deleted and `404` when unknown, plus refusal tests for unknown id and non-service tokens.
- [ ] Verify a cluster agent receiving `401` on `PUT /clusters/{id}` / `POST /events/claim` logs it via `onError` and does not re-create the cluster, while the service token can still register it again.

## Out of scope

- Revoking or rotating a cluster token without removing the cluster.
- Dropping `station_run.dispatch` or `station_run.abort` events, or altering cluster-agent shutdown behaviour beyond logging 401 and retrying.
