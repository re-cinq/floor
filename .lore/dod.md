# Definition of Done

> After this ticket Studio can run one cell of an experiment: the station alone, with the arm's model, in its own checkout at the task's start commit.

**Strategy: `direct`** — Studio's WebSocket server (`startStudio`) and React UI (`App` / `ExperimentPlan`) already exist as testable seams; `experiment.run_cell`, `experiment.cells`, and the Plan tab cell controls can be exercised directly through them and fail today because the requests and UI controls are absent.

The red bar is CI's to show: `@re-cinq/floor-studio` imports workspace packages through their compiled `dist/` entrypoints (`@floor/agent-runner/vendor`, `@re-cinq/floor-pipeline`, `@re-cinq/floor-assembly-lines`), which are unbuilt in this pod. The CI jobs `test @re-cinq/floor-studio 1/3`, `test @re-cinq/floor-studio 2/3`, and `test @re-cinq/floor-studio 3/3` in `.github/workflows/ci.yml` run `npm run build` and `npm run test -w @re-cinq/floor-studio -- --shard=<n>/3`.

## Done when these pass

- [ ] **runs one cell on an isolated pinned checkout, caches setup per task, writes cell.json and transcript.jsonl, and leaves the subject repository and agent file untouched** — Verifies `experiment.run_cell`, `experiment.cell` push, `experiment.cells`, isolated `start_sha` checkout on branch `task/<task>` with no remotes or later commits, setup caching per `(task, start_sha)`, `cell.json` fingerprint/produces/optional cost omission, `done: failed` outcome handling, `transcript.jsonl`, and untouched subject repo and agent file.
  `packages/studio/src/backend/experiment-run-cell.acceptance.test.ts`

- [ ] **records state error with reason and no outcome when the agent exits non-zero, reports is_error: true, or states no outcome** — Verifies `cell.json` `state: "error"`, `reason` precedence (result text, else last stderr line, else `exit code <n>`), `exit_code`, and omission of `outcome`.
  `packages/studio/src/backend/experiment-run-cell.acceptance.test.ts`

- [ ] **refuses duplicate runs, unknown cells, escaping needs, non-git subject repos, instruction files above cells, and failing setup** — Verifies all pre-run and setup refusals leave `cell.json` and `prepared/` clean without writing results.
  `packages/studio/src/backend/experiment-run-cell.acceptance.test.ts`

- [ ] **changes station_version when the station prompt, setting, extra, needs, produces, or outcomes change, and keeps it when another node changes** — Verifies `stationVersionOf` sensitivity across all six station components and isolation from other nodes.
  `packages/studio/src/backend/experiment-run-cell.acceptance.test.ts`

- [ ] **runs a cell from the Plan tab, shows running then done: success with Run disabled, opens the transcript on row click, and restores state on reload** — Verifies Permission choice (`acceptEdits` default), `not run` -> `running` -> `done: success` row states, `Run` button disabling, opening the transcript with `RunTranscript`, and state reload from `experiment.cells`.
  `packages/studio/web/src/app/App.experiment-run-cell.acceptance.test.tsx`

## Facets

- [x] Implement `stationVersionOf(collection, line, station)` in `packages/studio/src/backend/experiments/station-version.ts` (first 12 hex of sha256 over sorted-key JSON of `{ settings, prompt, extra, needs, produces, outcomes }`).
- [x] Add `experiment.run_cell`, `experiment.cells`, `experiment.cell` server frame, and `CellResult` schemas/types to `packages/studio/src/protocol.ts` and `StudioConnection`.
- [ ] Implement checkout preparation (`$XDG_CACHE_HOME/floor-studio/cells/<packHash12>/<experiment>/prepared/<task>-<start_sha>/`, setup once per task/sha, cleanup on failure, copy to `<version>/<task>/<arm>/rep-<n>/`) and pre-run refusals (problems, invalid cell, existing result, already running, non-git repo, instruction files above cells, escaping file needs).
- [x] Finish `experiment.run_cell`: the handler is registered and refuses on problems, not-a-cell and existing result; still owed: already running, checkout, agent start, cell.json/transcript writes. (`experiment.cells` is done; `stationVersionOf` landed this round.)
- [x] (orig) Wire `experiment.run_cell` and `experiment.cells` handlers using `previewOf`, `startAgentRun` in `<checkout>.run/`, `cli_version`, error vs `done` classification, and atomic rename writes of `cell.json` + `transcript.jsonl` under `experiments/<id>/cells/<version>/<task>/<arm>/rep-<n>/`.
- [x] Update `ExperimentPlan` (and `StudioConnection`) with Permission choice, per-row `Run` button and cell state (`not run`, `running`, `done: <outcome>`, `error: <reason>`), live `experiment.cell` updates, initial `experiment.cells` fetch, and transcript drawer/panel via `RunTranscript`.
- [x] Update `packages/studio/README.md` (frames and screens) and `docs/experiments.md` (move built items out of "not built yet" and link each claim to the test that proves it).

## Out of scope

- Rerunning cells that ended in `error` (#376)
- Running all cells, wave scheduling, parallelism, budget cap, and judge scoring (#375, #376)
- The report view, ranking table, inline SVG charts, older-version banner/dropdown, and PDF export
- Cluster execution (`runs_on: cluster`) or non-local launchers

- [x] `preparedCheckoutOf` in `packages/studio/src/backend/experiments/cell-checkout.ts`: init, fetch start_sha alone, branch `task/<task>`, no remote, setup (happy path, unit-tested).
- [ ] Prepared checkout still owed: failed setup refused with `setup failed: <last 2000 chars>` and prepared folder removed; setup once per (task, start_sha); copy to `<version>/<task>/<arm>/rep-<n>/`; `<repo> is not a git repository`; instruction files above cells; escaping file needs; wire into the handler.
- [x] Failed setup refused with `setup failed: <last 2000 chars>` and prepared folder removed (in `preparedCheckoutOf`).
- [x] Setup runs once per (task, start_sha): `preparedCheckoutOf` reuses an existing prepared folder.
- [ ] Still owed: copy prepared folder to `<version>/<task>/<arm>/rep-<n>/`; non-git repo; instruction files above cells; escaping file needs; already running; agent start; cell.json/transcript; Plan tab UI.

- [x] CI lint/typecheck findings: station-version.ts lint (callee below caller, id-length, chain, complexity) and web StudioConnection ignoring the experiment.cell frame (Plan tab will subscribe to it).
- [x] `cellCheckoutOf` copies the prepared folder to `<root>/<experiment>/<version>/<task>/<arm>/rep-<n>/` (not yet wired into the handler).

- [x] Instruction file (CLAUDE.md/AGENTS.md/GEMINI.md) above the cells folder refused (`instructionFileAboveOf`, wired into the handler).
- [x] Non-git `subject.repo` refused in `preparedCheckoutOf` (not yet wired into the handler).
- [ ] Still owed: wire checkout into handler; escaping file needs; already running; agent start; cell.json/transcript; Plan tab UI; docs.
- [x] Need file that leaves the experiment folder refused with `task <id> need <name> leaves the experiment folder` (handler; unit test in experiment-run-cell-request.test.ts, not run here: packages are unbuilt in the pod).
- [ ] Still owed: wire checkout into handler; already running; agent start; cell.json/transcript; Plan tab UI; docs.
- [x] Need file that leaves the experiment folder refused (handler + unit test; not run here, packages are unbuilt in the pod).
- [ ] Still owed: wire checkout into handler; already running; agent start; cell.json/transcript; Plan tab UI; docs.
- [x] CI build finding: duplicate `escaping` declaration in experiment-run-cell-request.ts removed (a merge left the block twice).
- [ ] Still owed: wire checkout into handler; already running; agent start; cell.json/transcript; Plan tab UI; docs.
- [x] Checkout wired into the handler (`cellCheckoutOf`; setup failure refused through `experiment.run_cell`, unit test not run here: deps missing in the pod).
- [ ] Still owed: already running; agent start; cell.json/transcript; Plan tab UI; docs.
- [x] Already-running refusal (`<task>/<arm>/rep-<n> is already running`) in the handler via an in-flight set (unit test; not run here, no node_modules in the pod; formatter/lint not run either).
- [ ] Still owed: agent start (previewOf/startAgentRun in `<checkout>.run/`); cell.json/transcript; Plan tab UI; docs.
- [x] Agent start in the cell run folder, cell.json and transcript writes, experiment.cell push (cell-result.ts; no node_modules in the pod, so nothing ran here).
- [ ] Still owed: Plan tab UI (Run button, states, Permission, transcript); docs.
- [x] CI build finding: arm effort (string) narrowed to the Effort union before previewOf (effortOf). No node_modules in the pod, so no formatter/lint/test ran.
- [ ] Still owed: Plan tab UI (Run button, states, Permission, transcript); docs.
- [x] Plan tab: Permission select, Run button, row states, live `experiment.cell`, transcript on row click via new `experiment.transcript` request (no node_modules in the pod, nothing ran here). CI unit-test fix: the run-cell request test contexts now read the cell collection.
- [ ] Still owed: README and docs/experiments.md. Acceptance test "refuses duplicate runs, ..." plants AGENTS.md above the cells folder before the setup-failure request, so `setup failed:` can never be reached (reported test_wrong).
- [x] README and docs/experiments.md updated with links to the run-cell tests.
- [x] CI findings fixed: request-list tests (experiment.transcript), need-escape test gives the other needs, lint refactors of the run-cell handler, cell-result, ExperimentPlan and StudioConnection (no node_modules in the pod: nothing ran here).
- [x] CI finding: CellTranscript rendered its region before lines loaded (test read only 'Raw'); now renders after load (no node_modules: nothing ran here).
- [x] CI finding: fire-and-forget experiment.cells / experiment.transcript reads rejected on socket close at teardown (unhandled rejection); now caught (no node_modules: nothing ran, lint/typecheck findings were truncated in the brief).
- [x] CI lint/typecheck findings: StudioConnection imports the request types it uses, failureReasonOf split, helper order in the run-cell handler, test param name (no node_modules: nothing ran here).
- [x] Test gap: experiment.transcript refuses a task/arm that is not a cell (cellsOf membership), nothing run here (no node_modules).
- [x] Test gaps 1 and 2: task id and arm key must be safe path segments (`enforceCellSegment`), refused before any checkout (no node_modules: nothing ran here).
- [x] Test gap 3: `experiment.cells` drops a cell.json that fails `cellResultSchema` (no node_modules: nothing ran here).
