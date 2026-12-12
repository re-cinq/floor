# Definition of Done

> #374 stores each cell under the version of the station that ran it. After this ticket the page says whether the results are for the station as it is now, and shows the results of any version.

**Strategy: `direct`** — A seam already exists in the Studio protocol (`packages/studio/src/protocol.ts`), request handlers (`packages/studio/src/backend/requests.ts`, `experiment-list-request.ts`), URL selection (`packages/studio/web/src/socket/fragment.ts`), and experiment tabs (`packages/studio/web/src/app/ExperimentTabs.tsx`). The backend and browser acceptance tests exercise those entry points directly and fail because `experiment.results`, `experiment.list` version state, the `Results` tab, and `&version=` are not implemented yet.

## Done when these pass

- [ ] **Tracks station versions and `experiment.list` state across station edits, unrelated edits, and removed lines** — verifies `experiment.results` returns `current`, `shown`, `versions`, and `cells` as station prompt, settings, `.extra.md`, needs, produces, outcomes, another node, or the line itself change, and verifies `experiment.list` reports `station`, `state: "current" | "older"`, or omits `state` when no cells exist
  `packages/studio/src/backend/experiment-results.acceptance.test.ts`
- [ ] **Lists versions newest first, answers only the requested version's cells in plan order, and refuses an unknown version** — verifies default `shown` picks the newest version, `version` selects an older version's cells in plan order, and an unknown `version` is refused with `<id> has no results for version <version>`
  `packages/studio/src/backend/experiment-results.acceptance.test.ts`
- [ ] **Answers empty `versions` when no cells exist and skips broken `cell.json` files** — verifies `{ versions: [], cells: [] }` with no cells and ignores an unreadable `cell.json` beside valid ones
  `packages/studio/src/backend/experiment-results.acceptance.test.ts`
- [ ] **Shows `No results yet`, tracks current vs older status line, switches versions in the URL, and restores on reload** — verifies the `Results` tab beside `Edit` and `Plan`, hidden `Version` select when empty, `<version> · <n> cells · <date>` options with ` (current)`, the older-version status line, the cells table with `not stated` cost, `&version=<version>` URL persistence, and reload retention
  `packages/studio/web/src/app/App.experiment-results.acceptance.test.tsx`
- [ ] **Shows old results when the experiment's line left the pack** — verifies `Results` renders the previous version's cells without marking any version current when the line is removed from the pack
  `packages/studio/web/src/app/App.experiment-results.acceptance.test.tsx`

## Facets

- [ ] Replace `experiment.cells` with `experiment.results` in `packages/studio/src/protocol.ts`, `packages/studio/src/backend/requests.ts`, `packages/studio/web/src/socket/studio-connection.ts`, and `packages/studio/web/src/app/use-experiment-cells.ts`
- [x] (default case: current version's cells, versions newest first; added beside `experiment.cells`) Implement `experiment.results` handler reading version folders under `cells/`, skipping unreadable `cell.json`, sorting versions newest first by `started_at`, computing `current` (or `""` when line/station left the pack) and `shown`, and refusing unknown versions
- [x] Extend `experiment.list` with `station?: string` and `state?: "current" | "older"` (omitted when the experiment has no cells)
- [x] Add `version` to URL fragment selection in `packages/studio/web/src/socket/fragment.ts` and `Results` tab to `ExperimentTabs` with `Version` select, status line, empty state, and cells table
- [ ] Update `packages/studio/README.md` and `docs/experiments.md` to move built parts out of "not built yet" and link each claim to the test that proves it

## Out of scope

- Running all cells or "Run on current version" action (#376)
- Ranking, charts, and PDF export in the Results tab
- Models from earlier cells in `models.list`

- [ ] `experiment.results` with `version` given, an unknown version refused, current `""` after the line left the pack, a broken `cell.json` skipped: test each in `experiment-results-request.test.ts`
- [ ] Remove `experiment.cells` once the browser reads `experiment.results`
