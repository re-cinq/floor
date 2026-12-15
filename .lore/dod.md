# Definition of Done

> Metric: floor_parks_total{line_id,node_id,reason} from parking edges
>
> **What a park is:** a finished visit whose outcome takes an edge that either:
> - enters a station whose kind is `human`, or
> - is marked `park: true` in the line.
>
> **Line change:** an edge gets an optional `park: boolean`. Its description reads: "This edge stops the run for a person: a run that takes it counts as parked under `floor_parks_total`, with the outcome as the reason." The edge schema is `lineEdgeOf` in `packages/pipeline/src/definition-schemas.ts`, mapped in `shape.ts`. It is passed through to the store's line body. It changes no routing.
>
> **Metric:** `floor_parks_total`, labels `line_id`, `node_id` (the node of the visit that parked) and `reason` (that visit's outcome). Cancelled visits are left out.

**Strategy: `direct`** — Existing seams cover every surface: `definitionSchemas` and `lintCommand` validate and map line edges, and `RunStore.metrics` / `GET /metrics` serve Prometheus gauge series over both the memory and Postgres stores.

## Done when these pass

- [ ] **keeps park: true on an edge in lineBodySchema, describes it, and passes it through pipelineOf and fileOf** — `lineEdgeOf` accepts optional `park: boolean` with the specified description and preserves it across `lineBodySchema`, `pipelineOf`, and `fileOf`.
  `packages/pipeline/src/definition-schemas.park-edge.acceptance.test.ts`

- [ ] **refuses park: "yes" in lineBodySchema** — `lineBodySchema.safeParse` rejects a non-boolean `park` value on an edge at `["edges", 0, "park"]`.
  `packages/pipeline/src/definition-schemas.park-edge.acceptance.test.ts`

- [ ] **refuses park: "yes" in floor lint, naming the edge and boolean type** — `floor-pipeline lint` (`lintCommand`) fails with exit code 1 for `park: "yes"`, naming the edge and boolean type mismatch rather than treating `park` as an unknown key or silently passing once `park` is in `lineEdgeOf`.
  `packages/pipeline/src/definition-schemas.park-edge.acceptance.test.ts`

- [ ] **exposes floor_parks_total{line_id,node_id,reason} as a gauge in Prometheus text on memory and postgres** — Counts finished non-cancelled visits whose outcome takes an edge marked `park: true` or entering a `human` station, ignores unmarked edges to agent stations and cancelled visits, and renders `# TYPE floor_parks_total gauge` sorted by label code point on `GET /metrics` for both stores.
  `apps/api/src/routes/metrics-parks.acceptance.test.ts`

## Facets

- [x] Add `park?: boolean` to `LineEdge` (`packages/contracts/src/definitions.ts`) and `park: z.boolean().describe(...).optional()` to `lineEdgeOf` (`packages/pipeline/src/definition-schemas.ts`), keeping `shape.ts` pass-through intact.
- [x] Update `floor lint` (`packages/pipeline/src/collection/unknown-keys.ts` / `lint-shape.ts` / `lint-rules.ts`) so invalid types on line schema fields like `park: "yes"` are refused and name the edge and boolean type.
- [x] Add the `floor_parks_total` query to `seriesSnapshot` in `packages/store/src/metrics-sql.ts` (or a sibling module) using each run's `line_hash` version and `selectEdge` matching (`on = outcome`, falling back to `always`, leaving out `cancelled` visits), plus its pure twin in `packages/store/src/memory-run-metrics.ts`, and render it as a gauge in `apps/api/src/routes/metrics.ts`.
- [x] Update `website/src/content/docs/reference/metrics.md`, `packages/docs-reference/src/reference.test.ts` (if edge keys assertion lists edge properties), and run `npm run docs:generate` so `website/src/content/docs/specs/pipeline-file.md` and `website/public/schemas/` stay in sync.

## Out of scope

- Changing line routing or transition behaviour in `packages/assembly-lines/src/transition.ts` for `park: true` edges.
- Updating `re-cinq/lore-security`'s `implementation-loop` pipeline to mark its parking edges `park: true` (tracked as a follow-up outside `floor`).
