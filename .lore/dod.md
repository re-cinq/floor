# Definition of Done

> After this ticket one button runs every cell of the plan, and Studio can be stopped and started again without losing finished work.

**Strategy: `direct`** — `packages/pipeline/src/experiment.ts` already exports `cellsOf` and `planOf`, `packages/studio/src/protocol.ts` and `packages/studio/src/backend/requests.ts` route typed WebSocket experiment requests, `experiment-run-cell-request.ts` already isolates cell checkouts and writes `cell.json` per station version, and `ExperimentPlan.tsx` renders the Plan tab. The new requests, scheduler, estimate fields, and progress grid can be wired directly through those existing entry points.

Note on running Studio tests in this pod: `packages/studio` resolves workspace dependencies (`@floor/agent-runner/vendor`, `@re-cinq/floor-pipeline`, `@re-cinq/floor-assembly-lines`, `@floor/api/sink-event`) through their built `dist/` outputs, and this pod forbids `npm run build`. The pipeline test ran directly; the Studio red bar was verified with a temporary source-aliased Vitest config and will be confirmed natively by CI (`test @re-cinq/floor-studio`).

## Done when these pass

- [x] **sorts cells by replicate then task then arm in file order while cellsOf keeps its order** — verifies `runOrderOf(experiment)` orders replicate 1 across all tasks and arms before replicate 2 while `cellsOf` retains task-arm-replicate order.
  `packages/pipeline/src/experiment-run-order.acceptance.test.ts`

- [ ] **runs replicate 1 before replicate 2, schedules by vendor up to parallel, caps budget, counts uncosted cells, and estimates cost** — exercises `experiment.start`, `experiment.progress` (push and request), `experiment.plan` (`costUsd` and `noEstimate`), `parallel` concurrency cap, `vendorOf` lane selection, `budget_usd` cap (`budget_reached`), and `uncosted` counting.
  `packages/studio/src/backend/experiment-run.acceptance.test.ts`

- [ ] **cancels running agents without writing cell.json, refuses invalid start/cancel states, and resumes after studio restart** — exercises `experiment.cancel` killing the child process without leaving `cell.json`, refusing `experiment.cancel` when idle and second `experiment.start` when running, reloading finished `cell.json` as `idle` after Studio restart, and resuming only the remaining cells.
  `packages/studio/src/backend/experiment-run-recovery.acceptance.test.ts`

- [ ] **reruns only errors with rerun_errors, isolates new station versions, and refuses failing setup before any agent runs** — exercises `rerun_errors: true` clearing and rerunning only error cells, refusing plain `experiment.start` when no waiting cells remain, isolating new station versions while preserving older `cell.json` files, and refusing `experiment.start` on setup failure before running any agent.
  `packages/studio/src/backend/experiment-run-recovery.acceptance.test.ts`

- [ ] **runs all cells from Start, turns into Cancel, survives reload while running, resumes, reruns errors, opens transcript, and switches to Run on current version** — exercises the Plan tab estimate line, progress grid (`waiting` -> `running` -> `done` / `error`), done count and budget spent, reload persistence while running, transcript opening, and primary/quiet action transitions (`Start`, `Cancel`, `Resume`, `Rerun errors`, `Run on current version`).
  `packages/studio/web/src/app/App.experiment-run.acceptance.test.tsx`

## Facets

- [x] Add `runOrderOf(experiment)` to `packages/pipeline/src/experiment.ts` (re-exported from `index.ts`).
- [x] Add optional `costUsd` and `noEstimate` to `Plan.estimate`.
- [x] Add `experiment.start`, `experiment.cancel`, `experiment.progress` request/result/push schemas to `packages/studio/src/protocol.ts` and corresponding `StudioConnection` methods.
- [x] Implement `experiment.plan` empirical `costUsd` / `noEstimate` calculation from earlier pack cells matching model and effort.
- [x] Implement experiment runner orchestration: preflight checks before running any agent, `runOrderOf` + `vendorOf` slot scheduling capped at `parallel`, budget cap (`budget_reached`), `uncosted` tracking, `experiment.cancel` process termination without `cell.json`, `rerun_errors`, and restart recovery from stored `cell.json`.
- [x] Replace the Plan tab table with the progress grid, estimate line, done/budget summary, primary action button (`Start` / `Cancel` / `Resume` / `Run on current version`), and quiet `Rerun errors` button.
- [x] Update `packages/studio/README.md` and `docs/experiments.md` to move built parts out of "not built yet" and link each claim to the test that proves it.

## Out of scope

- Judging cell outputs, scoring, or ranking arms (subsequent Experiments tickets).
- Running cells remotely on cluster pods (`runs_on` remains local).
- Modifying `experiment.results` or the Results tab beyond keeping existing behavior intact.
- [x] Replace the placeholder handlers in `packages/studio/src/backend/experiment-run-request.ts` (they refuse) with the runner.
- [x] Placeholder handlers in `experiment-run-request.ts` return a rejected Promise (fixes CI type error: `enforce` returned void).
- [x] Export `EarlierCell` from `packages/pipeline/src/index.ts` (CI build error in studio).
- [x] Plan tab estimate line: `Estimate: about $<n>, at most $<budget>` when `costUsd` is known.
- [x] CI lint findings of 7b375e55 fixed (max-params, max-statements, complexity, nested loop, flag param); a cell is `running` only once its agent has started.
- [ ] Acceptance test `experiment-run.acceptance.test.ts` expects `uncostedCount` 1 for 2 uncosted sonnet cells (2 tasks x 1 sonnet arm); check after CI.
- [x] Plan tab keeps the per-cell Run button and "not run"/"done: <outcome>" texts of #406 beside the progress grid (CI regression in run-cell and scoring acceptance tests).
