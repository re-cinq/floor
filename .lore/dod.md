# Definition of Done

> After this ticket each finished cell is scored by the subject's own checks, such as its tests and its linter.

**Strategy: `direct`** — `experiment.run_cell` (`storeCell` / `scoreCell`) and `experiment.results` already exist as the backend entry points for scoring finished cells and reading results, and `ExperimentPlan` / `ExperimentResults` already render cell details and columns on the frontend.

The red bar is CI's to show because `@re-cinq/floor-studio` imports built `dist/` outputs from sibling workspace packages (`@floor/agent-runner/vendor`, etc.) and this pod does not run workspace builds (`npm run build`). CI runs these tests in `.github/workflows/ci.yml` jobs `test @re-cinq/floor-studio 1/3`, `test @re-cinq/floor-studio 2/3`, and `test @re-cinq/floor-studio 3/3`.

## Done when these pass

- [ ] **writes checks.json with pass/fail, 4000-char tail, agent changes, and isolated copy, exposes checks in experiment.results, and skips error cells and subjects without checks** — pins `checks.json` schema without `setup` when omitted, exit codes and 4000-char combined stdout/stderr tail, visibility of agent-written files, checkout isolation (deletes in copy leave checkout intact and copy is removed), `CellResult.checks` in `experiment.results`, and skipping `error` cells and subjects without checks
  `packages/studio/src/backend/experiment-checks.acceptance.test.ts`

- [ ] **kills a timed-out check and its child process while keeping its tail, and stops checks when setup fails after agent changes** — pins process-group termination on `timeout_minutes` (`timed_out: true`, `exit_code: null`, preserved `tail`, subsequent check still runs, no surviving child process) and `setup` failure (`setup.passed: false`, `checks: []`)
  `packages/studio/src/backend/experiment-checks.acceptance.test.ts`

- [ ] **rescores a done cell whose score files are missing on experiment.results, keeps cell.json unchanged when a scorer throws, and still runs the next scorer** — pins lazy scoring of missing score files on `experiment.results`, `{ "error": "<message>" }` written to a throwing scorer's own file while keeping `cell.json` untouched, and continuing to run remaining scorers
  `packages/studio/src/backend/experiment-checks.acceptance.test.ts`

- [ ] **shows pass counts, install failed, and – in the Results Checks column, and lists each check with its tail when opening a cell** — pins the `Checks` column (`1 of 2`, `install failed`, `–`) in `ExperimentResults` and per-check name and tail display when opening a finished cell on `ExperimentPlan`
  `packages/studio/web/src/app/App.experiment-checks.acceptance.test.tsx`

## Facets

- [x] Define `ChecksScore` schema and `CellResult.checks?: ChecksScore` in `packages/studio/src/protocol.ts`
- [x] Add `packages/studio/src/backend/experiments/score-checks.ts` to copy the cell checkout, run `setup` (if configured) and sequential `sh -c` checks with process-group timeout and 4000-char stdout+stderr tail, write `checks.json`, and remove the copy
- [x] Refactor `scoreCell` in `packages/studio/src/backend/experiments/score-cell.ts` into a scorer list (`score-reference` and `score-checks`) where a throwing scorer writes `{ "error": "<message>" }` to its own file without failing `cell.json` or stopping subsequent scorers
- [x] Wire `experiment.results` in `packages/studio/src/backend/experiment-results-request.ts` to score missing score files for `done` cells and attach `checks` from `checks.json`
- [x] Add the `Checks` column (`<n> of <m>`, `install failed`, `–`) to `ExperimentResults` and render each check with its tail when opening a cell in `ExperimentPlan` (plus request/cell checks loading if needed)
- [x] Update `packages/studio/README.md` and `docs/experiments.md` to mark checks scoring as built with its test links

## Out of scope

- Acceptance test scoring (`acceptance.json`)
- LLM judge scoring (`judge.json`, #380)
- Running experiments on a cluster, parallel cell waves, and budget caps
- Ranking, charts, and PDF export
- [x] Rescore done cells with a missing checks.json when experiment.results is read (scoreLeftOvers covers acceptance only)
