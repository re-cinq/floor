# Definition of Done

> Each agent station on the canvas links to the experiments for that station — or lets you create one when there are none.

**Strategy: `direct`** — `experimentListHandler`, `StationPanel`, `NewExperiment`, `ExperimentTabs`, and URL fragment selection already exist as direct seams.

The red bar is CI's to show (`test @re-cinq/floor-studio 1/3`, `test @re-cinq/floor-studio 2/3`, `test @re-cinq/floor-studio 3/3` in `.github/workflows/ci.yml`), because `@re-cinq/floor-studio` imports `@re-cinq/floor-*` workspace packages via compiled `dist/` entrypoints and workspace builds (`npm run build`) are prohibited in this pod.

## Done when these pass

- [x] **experiment.list latest_at** — `experiment.list` returns `latest_at` as the newest `started_at` across all versions under `cells/`, includes `station` from `experiment.json`, and leaves `latest_at` out when no cell exists
  `packages/studio/src/backend/experiment-list.acceptance.test.ts`
- [x] **experiment.list best_arm and missing-line state** — `experiment.list` returns `best_arm` (rank 1 in `summary.json` of the current version), leaves it out when `summary.json` is missing or unreadable, and leaves `state` out when the experiment's line left the pack
  `packages/studio/src/backend/experiment-list.acceptance.test.ts`
- [x] **StationPanel Experiments · n menu, filtering, and live reload** — An agent station lists matching experiments newest first as `<id> · <date of latest_at, or "no runs"> · <best_arm, or "–"> · <"current" | "older version">`, excludes other stations and gone lines, and drops a deleted folder on collection reload
  `packages/studio/web/src/app/App.station-experiments.acceptance.test.tsx`
- [x] **StationPanel row opens Results tab by URL** — Choosing a row opens that experiment on its `Results` tab and sets `experiment` and `tab=Results` in the URL fragment
  `packages/studio/web/src/app/App.station-experiments.acceptance.test.tsx`
- [x] **StationPanel New experiment and non-agent guard** — An agent station with no matching experiments shows `New experiment`, creates `experiment.json` with that station's `line` and `station` and opens its `Edit` tab, while a human station shows neither button
  `packages/studio/web/src/app/App.station-experiments.acceptance.test.tsx`

## Facets

- [x] Extend `ExperimentListing` in `packages/studio/src/protocol.ts` with optional `latest_at` and `best_arm`, and update `experimentListings` in `packages/studio/src/backend/experiment-list-request.ts` to populate `station` (even with no cells), `latest_at`, `best_arm` (rank 1 of current `summary.json`), and omit `state` when the line left the pack (`current === ""`).
- [x] Update existing strict `toEqual` expectations in `packages/studio/src/backend/experiment-results-request.test.ts` and `packages/studio/src/backend/experiment-results.acceptance.test.ts` for the added `latest_at` / `station` fields where cells exist.
- [x] Wire URL `tab` selection into `ExperimentTabs` (`packages/studio/web/src/app/ExperimentTabs.tsx` / `App.tsx`) so opening `#...&experiment=<id>&tab=Results` selects the `Results` tab.
- [x] Pass `line` id, station `experiments`, and navigation/creation callbacks into `StationPanel` (`packages/studio/web/src/app/StationPanel.tsx` via `LineScreen.tsx` / `Inspector.tsx` / `App.tsx`) and support initial `line` and `station` in `NewExperiment.tsx`, opening the created experiment's `Edit` tab on create.
- [x] Update `packages/studio/README.md` and the last paragraph of "The report" in `docs/experiments.md` to move what is now built out of the "not built yet" text and link each claim to the test that proves it.
- [x] `experiment.list` reads `latest_at` and `state` from every `cell.json` under `cells/`, including cells of arms outside the plan.

## Out of scope

- Showing experiment controls on human or service stations.
- Computing or writing `summary.json` ranking (#382) or modifying the sidebar `ExperimentList.tsx` row format.
- Adding a separate experiments watcher outside collection reloads and experiment creation.
