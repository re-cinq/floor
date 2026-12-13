# Definition of Done

> After this ticket an experiment whose `runs_on` names a cluster runs its cells there, as visits on a real floor, with **no change to the floor**: Studio only applies definitions and starts runs, as it already does for floor test runs.

**Strategy: `direct`** — Seams already exist at `experiment.run_cell`, `experiment.start`, `experiment.cancel`, `experiment.validate`, and the Plan tab (`ExperimentTabs` / `ExperimentPlan`), which today explicitly refuse or lock non-local `runs_on`. Cluster execution can be wired behind those seams in `packages/studio/src/backend/experiments/` and `packages/studio/web/src/app/`.

## Done when these pass

- [ ] **applies only one line and one agent copy per arm, leaving the rest of the pack off the floor** — Starting a cluster cell applies only `experiment--<id>--<station>` and the arm's agent copy via the narrowed overlay, leaving other lines, stations, and agents off the floor.
  `packages/studio/src/backend/experiment-run-cell-cluster.acceptance.test.ts`

- [ ] **writes the arm model, effort, cluster tag, and push paragraph onto the agent copy while keeping the pack file and station version unchanged** — The applied agent copy carries the arm's model, effort (`config.effort`), `tags: ["cluster:<id>"]`, and trailing push paragraph, `prompt_sha256` hashes the copy prompt, `cli_version` is `cluster:<id>`, and both the pack file and `station_version` stay unchanged.
  `packages/studio/src/backend/experiment-run-cell-cluster.acceptance.test.ts`

- [ ] **creates distinct agent ids for different models and for two efforts of the same model** — Running arms with different models and with two efforts of the same model applies distinct `<agent>--<model slug>` and `<agent>--<model slug>--<effort>` definitions.
  `packages/studio/src/backend/experiment-run-cell-cluster.acceptance.test.ts`

- [ ] **gives the visit brief the git need at start_sha with write access and experiment_branch holding the cell branch** — The visit's brief carries the subject git need at `start_sha` with `access: "write"`, `experiment_branch` set to `experiments/<id>/<version>/<task>/<arm slug>/rep-<n>`, and file needs stored as blobs first.
  `packages/studio/src/backend/experiment-run-cell-cluster.acceptance.test.ts`

- [ ] **writes a done cell.json with summed llm_call cost, tokens, turns, runs_on, and ordered transcript.jsonl** — Reporting `success` with two `llm_call` records and `turn`/`log` records writes a `done` `cell.json` with summed `cost_usd`, `tokens`, `turns`, `exit_code: null`, `produced`, and `runs_on`, plus ordered `transcript.jsonl`.
  `packages/studio/src/backend/experiment-run-cell-cluster.acceptance.test.ts`

- [ ] **records an error cell with a reason when the floor run is cancelled without a report, not counting it as failed** — Cancelling the floor run externally without a report writes an `error` cell with a non-empty `reason` and no `outcome`.
  `packages/studio/src/backend/experiment-run-cell-cluster.acceptance.test.ts`

- [ ] **records an error cell when a visit is not claimed within the claim limit** — Leaving a cluster visit unclaimed past the 10-minute claim limit records an `error` cell with a reason.
  `packages/studio/src/backend/experiment-run-cell-cluster.acceptance.test.ts`

- [ ] **cancels the floor run with experiment cancelled and writes no cell.json on experiment.cancel** — Calling `experiment.cancel` cancels the floor run with reason `experiment cancelled` and writes no `cell.json`.
  `packages/studio/src/backend/experiment-run-cell-cluster.acceptance.test.ts`

- [ ] **reports a validate problem when the pack already defines experiment--<id>--<station>** — `experiment.validate` reports `<line or agent id> is already in the pack` when a generated id clashes with the pack.
  `packages/studio/src/backend/experiment-run-cell-cluster.acceptance.test.ts`

- [ ] **records an error cell naming the floor when the floor is unreachable** — An unreachable floor (or refused start / 2-minute disconnect) records an `error` cell whose `reason` names the floor.
  `packages/studio/src/backend/experiment-run-cell-cluster.acceptance.test.ts`

- [ ] **enables the Plan tab Start and cell Run buttons for a cluster experiment and runs a cell when clicked** — Removing the Plan tab cluster lock enables `Start` and cell `Run` buttons and runs a cluster cell to completion in the UI.
  `packages/studio/web/src/app/App.runs-on-cluster.acceptance.test.tsx`

## Facets

- [x] Add optional `runs_on: { floor, cluster, run, visit }` to `cellResultSchema` in `packages/studio/src/protocol.ts`.
- [x] Validate generated line/agent id collisions (`<id> is already in the pack`) and `git check-ref-format` branch validity (`arm <model> gives a branch name git refuses`) in `experiment.validate`.
- [x] Build the narrowed cluster overlay (`experiment--<id>--<station>` one-node line with `experiment_branch` arg and write access on subject `git` need; `<agent>--<model slug>[--<effort>]` agent copy with `tags: ["cluster:<id>"]`, model/effort, and trailing push paragraph) under `packages/studio/src/backend/experiments/` while keeping `station_version` from the pack files.
- [x] Store file needs as blobs, start the floor run (`experiments/cluster-cell.ts` `startClusterCell`, done-path only) with subject `git` `sha: start_sha` and `experiment_branch`, watch the visit to completion, and write `cell.json` (`exit_code: null`, `cli_version: "cluster:<id>"`, `prompt_sha256` of the copy, summed `llm_call` cost/tokens, turns, wall time, `runs_on`) and ordered `transcript.jsonl`.
- [x] Wire `startClusterCell` into `startCell`/`experiment.start` for cluster experiments (floor from `floors.json`/`token_env`, branch `experiments/<id>/<version>/<task>/<arm slug>/rep-<n>`, git item `<host>/<owner>/<name>@<branch>` with `sha: start_sha`).
- [x] Handle claim timeout (10 minutes), floor unreachable (2 minutes), refused start, and floor-side cancellation as `error` cells, and wire `experiment.cancel` to cancel the floor run with `experiment cancelled` without writing `cell.json`.
- [x] Remove the `"running on a cluster is not built yet"` refusal in `experiment-run-cell-request.ts` and `experiment-run-request.ts`, apply `parallel` and `budget_usd` without local vendor lanes, enable Plan tab `Start`/`Run` buttons for cluster experiments, and update existing tests that previously asserted the #385 refusal/lock (`runs-on.acceptance.test.ts`, `runs-on-refusals.test.ts`, `experiment-run-cell-cluster.test.ts`, `App.runs-on.acceptance.test.tsx`).
- [x] Update `packages/studio/README.md`, `docs/experiments.md` ("Running on a cluster"), and `docs/decisions.md` (recording that the agent copy carries the fixed push paragraph and `station_version` ignores it).
- [x] Report a floor that stays unreachable for 2 minutes after its run started as an `error` cell naming the floor.

## Out of scope

- Any changes under `apps/`, `packages/store/`, or `deploy/`.
- Scoring or judging cluster cells locally from a pushed remote branch (beyond writing `cell.json` and `transcript.jsonl` from the floor run).
- Building `models` from earlier cells (#374).