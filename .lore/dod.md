# Definition of Done

> After this ticket each finished cell keeps the agent's change as a patch, says how close its files are to a known good change, and says whether the station gave the expected outcome.

**Strategy: `direct`** — `validateExperiment`, `shaProblemsOf`, `experiment.run_cell` (plus `cellResultOf` / cell storage), and the Plan tab Results table already exist as real entry points.

The pipeline validation red bar ran in this pod; the Studio backend and web acceptance tests import upstream workspace packages through their compiled `dist/` entry points (which require `npm run build`, omitted in this pod), so their red bar is CI's to show in the `test @re-cinq/floor-studio 1/3`, `test @re-cinq/floor-studio 2/3`, and `test @re-cinq/floor-studio 3/3` jobs of `.github/workflows/ci.yml`.

## Done when these pass

- [ ] **reports task `<id>` reference_sha `<sha>` is not in `<repo>` when reference_sha is missing from the subject repository** — `shaProblemsOf` checks `reference_sha` against the subject repository alongside `start_sha`.
  `packages/pipeline/src/experiment-reference.acceptance.test.ts`

- [ ] **reports task `<id>` expects `<outcome>`, which station `<station>` does not report when expected_outcome is outside StationShape.outcomes** — `validateExperiment` checks each task's `expected_outcome` against `StationShape.outcomes`.
  `packages/pipeline/src/experiment-reference.acceptance.test.ts`

- [ ] **writes diff.patch from start_sha covering committed, edited, and untracked files while excluding ignored files and keeping checkout index unchanged** — `done` cells write `diff.patch` using a temporary index (`git add -A` + `git diff --cached --binary <start_sha>`), skip `reference.json` when `reference_sha` is absent, and leave `git status --porcelain` of the checkout untouched.
  `packages/studio/src/backend/experiment-scoring.acceptance.test.ts`

- [ ] **writes reference.json with sorted files, jaccard_files (1/3, 1, 0), binary line counts, renames, and never fetches reference_sha into checkout** — computes `reference.json` and `CellResult.reference` from the subject repo (`reference_sha`) and the checkout diff, handling binary files, renames (both paths), empty diffs (`1` vs `0`), and sorted lists without fetching `reference_sha` into the checkout.
  `packages/studio/src/backend/experiment-scoring.acceptance.test.ts`

- [ ] **sets outcome_matches on done cells with expected_outcome and omits it on error cells and tasks without expected_outcome** — `cell.json`, `experiment.cell` push frames, and `experiment.cells` record `outcome_matches` on `done` cells with `expected_outcome` and omit it on `error` cells or tasks without `expected_outcome`.
  `packages/studio/src/backend/experiment-scoring.acceptance.test.ts`

- [ ] **refuses experiment.plan when reference_sha is missing from repo or expected_outcome is not in station outcomes** — Studio's `shapeOf` passes station `outcomes` to `validateExperiment` and `experiment.plan` refuses with both problems without writing `plan.json`.
  `packages/studio/src/backend/experiment-scoring.acceptance.test.ts`

- [ ] **shows Outcome and Files columns in Results and opens a Diff section with the patch text when clicking a finished cell** — the Plan tab Results table renders `Outcome` (`changes_requested, as expected` / `success, expected changes_requested`), `Files` (`67% of the reference's files` with `+3 -1`, or `–` when no `reference_sha`), and a `Diff` region containing the patch text when a finished cell is opened.
  `packages/studio/web/src/app/App.experiment-scoring.acceptance.test.tsx`

## Facets

- [x] Add `outcomes: string[]` to `StationShape` in `packages/pipeline/src/experiment.ts`, validate `expected_outcome` in `validateExperiment`, and check `reference_sha` in `shaProblemsOf`.
- [x] Wire station `outcomes` in `shapeOf` (`packages/studio/src/backend/experiment-problems.ts`) so `experiment.validate` and `experiment.plan` enforce `expected_outcome`.
- [ ] Add the scoring seam (or reuse `#377`'s if present) and produce `diff.patch` via a temporary `GIT_INDEX_FILE` (`git add -A` + `git diff --cached --binary <start_sha>`) for every `done` cell without altering the checkout's index.
- [ ] Compute `reference.json` against `subject.repo` (`reference_sha` never fetched into checkout) with sorted `files`/`reference_files`, `additions`/`deletions` (binary files 0 lines), both paths for renames, and `jaccard_files`.
- [ ] Compute `outcome_matches` on `done` cells when `expected_outcome` is set (absent on `error` cells), extend `cellResultSchema` (`reference?`, `outcome_matches?`), and add the patch-reading request schema, handler, and `StudioConnection` method.
- [ ] Add `Outcome` and `Files` columns to the Plan tab Results table and render a `Diff` section with the patch text when opening a finished cell.
- [ ] Update `packages/studio/README.md` (frames and screens) and `docs/experiments.md` to move newly built statements out of "not built yet" and link each claim to its proving test.

## Out of scope

- Running `checks` (`checks.json`), `acceptance` tests (`acceptance.json`), or the `judge` station (`judge.json`).
- Running all cells automatically, parallel vendor lanes, budget cap, or cluster execution.
- Ranking summary, charts, version banner, or PDF export.
