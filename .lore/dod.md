# Definition of Done

> After this ticket a cell is scored by tests the agent never saw: red on the start commit, green on the agent's tree.

**Strategy: `direct`** — The experiment schema, validation, cell execution, cell result reading, protocol frames, and Plan tab UI already have clean seams. The scoring hook (`scoreCell` in `packages/studio/src/backend/experiments/score-cell.ts`, #377) is not merged yet, so this ticket adds that seam as #377 describes it alongside the acceptance scorer.

## Done when these pass

- [ ] **scores red-on-base/green-after as passed, unchanged tree as failed, forged acceptance file against reference_sha, task without acceptance without acceptance.json, keeps the acceptance file and reference_sha out of the cell checkout, and removes scoring copies** — verifies `acceptance.json` (`red_on_base`, `green_after`, `passed`, 4000-char `tail`, `timed_out`), `CellResult.acceptance`, checkout isolation from acceptance files and `reference_sha`, overwriting agent-forged acceptance files with `reference_sha`, omitting `acceptance.json` when `acceptance` is absent, and cleanup of scoring tree copies.
  `packages/studio/src/backend/experiment-acceptance.acceptance.test.ts`

- [ ] **reuses baseline/<task>.json across cells of one task and check_tasks, re-runs when reference_sha changes, reports non-red tasks in check_tasks, and passes spaced filenames as one argument** — verifies `experiments/<id>/baseline/<task>.json` caching across `experiment.check_tasks` and two arms of one task, invalidation when `reference_sha` changes, `experiment.check_tasks` `{ task, red, tail }[]` response, and shell-quoting `{files}` with spaces.
  `packages/studio/src/backend/experiment-acceptance.acceptance.test.ts`

- [ ] **reports the three acceptance validation problems through experiment.validate** — verifies missing `reference_sha`, missing `subject.acceptance_command`, and acceptance path missing from `reference_sha` produce the exact problem strings.
  `packages/studio/src/backend/experiment-acceptance.acceptance.test.ts`

- [ ] **checks tasks for start-red warnings while keeping Run working, and shows passed, failed, task not valid, and – in the Acceptance column before and after reload** — verifies the quiet "Check tasks" button and start-red warning in the Plan tab without blocking Plan or Run, and the Results table Acceptance column (`passed`, `failed`, `task not valid`, `–`) live and after reload.
  `packages/studio/web/src/app/App.experiment-acceptance.acceptance.test.tsx`

## Facets

- [x] Add optional `acceptance_command` to `subject` in `experimentSchema`, and add `reference_sha` / `acceptance_command` checks to `validateExperiment` and `reference_sha` file existence checks to `shaProblemsOf` in `packages/pipeline/src/experiment.ts`.
- [x] Add `experiment.check_tasks` schema, `acceptance` field on `cellResultSchema`, handler registration, and `StudioConnection` method in `packages/studio/src/protocol.ts`, `packages/studio/src/backend/requests.ts`, and `packages/studio/web/src/socket/`.
- [x] Make `experiment.check_tasks` handler real: calls `baselineOf` per task with acceptance (not run locally: no node_modules in pod).
- [x] Implement shell-quoted `{files}` runner with `sh -c` and 15-minute timeout (`packages/studio/src/backend/experiments/acceptance-run.ts`).
- [x] Implement `experiments/<id>/baseline/<task>.json` cache/invalidation: copy reference_sha files onto a copy of the prepared start tree, run the runner, store `{ start_sha, reference_sha, files, command, red, tail }`.
- [x] Add `scoreCell` seam in `packages/studio/src/backend/experiments/score-cell.ts` (per #377) with acceptance scorer writing `acceptance.json` beside `cell.json`, removing temporary tree copies, and attaching `acceptance` in `experiment.cells` (scoring missed `done` cells on read) and `experiment.cell`.
- [x] Update Plan tab (`packages/studio/web/src/app/ExperimentPlan.tsx`) with the quiet "Check tasks" button, start-red warning, and Acceptance column (`passed`, `failed`, `task not valid`, `–`).
- [x] Update `packages/studio/README.md` (frames and screens) and `docs/experiments.md` to move what is built out of "not built yet" and link each claim to its proving test.

- [x] Backend: cells whose agent wrote files (`fix` note) came back unscored in CI: the fake agent's checkout was taken from one prompt regex match and crashed writing `src/answer.cjs`; it now picks the match that is a git checkout, else the cwd without `.run`.
- [x] Fixture: fake agent takes its checkout from cwd (.run) and the fake acceptance runner logs only file args.
- [x] Rebase onto main (#403 replaced experiment.cells with experiment.results): acceptance attached in experiment.results; acceptance test moved off experiment.cells.
- [ ] Confirm CI green (docs site typedoc warning: `StationShape` referenced by `CollectionShape` but not exported — predates this branch).

## Out of scope

- Checks (`checks.json`), reference diff (`diff.patch` / `reference.json`), and judge (`judge.json`) scoring.
- Running all cells, waves, cancellation, budget cap, and cluster execution.
- Ranking, charts, and PDF export report views.
