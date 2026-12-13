# Definition of Done

> After this ticket the Results tab says which model works best for the station, by the experiment's own weights, with the same formula loop-bench uses (`~/workspace/loop-bench/src/core/ranking.ts`, ported, not imported).

**Strategy: `direct`** — `experimentSchema`, `validateExperiment`, `experiment.validate`, `experiment.results`, cell completion hooks, and `ExperimentResults` already exist as direct seams, and `summaryOf(experiment, cells)` is a pure function in `packages/pipeline/src/experiment-summary.ts` with a direct call boundary. `packages/pipeline/src/experiment-summary.acceptance.test.ts` fails locally because `./experiment-summary.js` is not built yet; the `@re-cinq/floor-studio` red bar is CI's to show in the `test @re-cinq/floor-studio 1/3`, `test @re-cinq/floor-studio 2/3`, and `test @re-cinq/floor-studio 3/3` jobs because Studio imports workspace packages from `dist/` and workspace builds do not run in this pod.

## Done when these pass

- [x] **computes success rates, judge means, spreads, cost per working result, scores, and ranks for two arms across three tasks** — `summaryOf` computes exact per-arm `working`, `success_rate`, `judge_mean`, `quality`, `cost_usd` (`p25`, `median`, `p75`), `wall_ms` (`p25`, `median`, `p75`), `cost_per_working_usd`, `score`, `rank`, `weights`, and `judge_cost_usd` excluding judge cost from arm cost
  `packages/pipeline/src/experiment-summary.acceptance.test.ts`
- [x] **weights tasks equally in success_rate, evaluates working-cell score rules, and falls back to success_rate without judge** — each task counts once regardless of replicate count, `acceptance.passed: false`, failed checks, and `outcome_matches: false` mark a cell not working while `score_error` alone still counts as working, and missing `judge` sets `judge_mean: null` and `quality` to `success_rate`
  `packages/pipeline/src/experiment-summary.acceptance.test.ts`
- [x] **excludes unpriced arms from priced cost bounds, ranks few and zero-working arms after working full arms, and ignores error cells** — unpriced arms have `cost_usd: null`, `cost_per_working_usd: null`, and score 0 on cost without shifting priced arms' log-scale bounds; `few: true` (`cells < 2`) and `working: 0` arms rank after working full arms; `error` cells increment `errors` and affect nothing else
  `packages/pipeline/src/experiment-summary.acceptance.test.ts`
- [x] **ranks by quality alone with weights { quality: 1, cost: 0, time: 0 } and validates ranking weights and quality shares** — custom `ranking` weights rank by quality alone, strict `experimentSchema` accepts valid `ranking` with defaults and rejects unknown keys, and `validateExperiment` rejects negative and all-zero `ranking.weights` and `ranking.quality`
  `packages/pipeline/src/experiment-summary.acceptance.test.ts`
- [ ] **reports negative ranking weights through experiment.validate** — `experiment.validate` surfaces `"ranking weights must not be negative"` on negative weights
  `packages/studio/src/backend/experiment-summary.acceptance.test.ts`
- [ ] **writes summary.json when a cell of the current version finishes, matches experiment.results, and answers an older version without overwriting summary.json** — Studio writes `experiments/<id>/summary.json` for the current version on cell completion and missing/stale reads, returns `summary` on `experiment.results`, and computes older versions afresh without overwriting `summary.json`
  `packages/studio/src/backend/experiment-summary.acceptance.test.ts`
- [ ] **shows the Ranking table above the cells with ranks, counts, worked share, judge mean, cost and time spreads, unpriced, few cells, and weights line** — the Results tab renders the Ranking table with Rank, Model (with `few cells`), Cells (`N` or `N · K error`), Worked, Judge, Cost, Time, Cost per working result, Score, and `Weights: quality 6, cost 2, time 2`
  `packages/studio/web/src/app/App.experiment-summary.acceptance.test.tsx`

## Facets

- [x] Replace `ranking: z.looseObject({}).optional()` in `packages/pipeline/src/experiment.ts` with the strict `ranking` schema (`weights` defaulting to `6, 2, 2` and `quality` defaulting to `0.7, 0.3`) and validate negative/all-zero weights and quality shares in `validateExperiment`.
- [x] Implement `summaryOf(experiment, cells)` in `packages/pipeline/src/experiment-summary.ts` and export it from `packages/pipeline/src/index.ts`.
- [x] Add `Summary` and `ArmSummary` schemas to `packages/studio/src/protocol.ts` and attach `summary` to `experimentResultsSchema`.
- [x] Write `experiments/<id>/summary.json` when a current-version cell finishes or is scored/judged, and return `summary` from `experiment.results` (writing `summary.json` when missing or older than a `cell.json` on the current version, never overwriting for an older version).
- [x] Render the Ranking table and `Weights:` line above the cells table in `packages/studio/web/src/app/ExperimentResults.tsx` and update existing Results tests if needed for the new `summary` field and second table.
- [x] Update `docs/experiments.md`, `packages/studio/README.md`, and `docs/decisions.md` (loop-bench ranking formula ported and why a working cell is defined as above).
- [x] Score cost, time and quality without arms that have no done cells (test gap 1).
- [x] Bound `judgeSchema` grades to 1..5 so `judge_mean` ignores out-of-scale judge.json (test gap 2, Studio test).

## Out of scope

- Charts (`quality` vs `cost`, score by part, time spread, results per task) and PDF export.
- Cluster execution (`Running on a cluster`) and experiment menu best-arm summary badges.
- Rerunning individual cells (`not built yet: it will be rerun only when asked`).
