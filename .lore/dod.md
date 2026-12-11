# Definition of Done

> Each experiment is its own subfolder, `<pack>/experiments/<id>/`, and Studio lists them all. New and Duplicate create a folder. The Line and Station dropdowns are filled from the open collection. The editor validates. Plan shows the cells, their count and the estimate. The `.gitignore` is written.

**Strategy: `direct`** — `lintCollectionDirectory` / `readCollectionDirectory` in `packages/pipeline/src/collection/lint-directory.ts` and `<App />` via `openPage` in `packages/studio/web/src/app/App.tsx` already exist as the real entry points. Every positive and negative requirement is pinned directly against those entry points with real files on disk and a real temporary git repo.

## Done when these pass

- [x] **skips experiments/ when linting and reading a collection, including markdown, YAML, and assembly-line.yaml inside it** — verifies `lintCollectionDirectory` and `readCollectionDirectory` ignore `experiments/` and do not treat files under it as lines, agents, or refused unread paths.
  `packages/pipeline/src/collection/lint-directory.acceptance.test.ts`

- [ ] **lists all experiments stored under `<pack>/experiments/<id>/`** — verifies Studio lists every experiment folder under `<pack>/experiments/<id>/`.
  `packages/studio/web/src/app/App.experiments.acceptance.test.tsx`

- [ ] **fills Line and Station dropdowns from the open collection and disables human stations** — verifies `Line` and `Station` `<select>` comboboxes populate from the open collection, update stations when line changes, and mark `kind: "human"` stations `disabled`.
  `packages/studio/web/src/app/App.experiments.acceptance.test.tsx`

- [ ] **shows Plan with the cells, their count, and the estimate, and writes plan.json** — verifies the Plan view (inline or `Plan` tab) displays the expanded `(task, arm, replicate)` cells, cell count, and cost/time estimate, and writes `experiments/<id>/plan.json`.
  `packages/studio/web/src/app/App.experiments.acceptance.test.tsx`

- [ ] **creates a subfolder with experiment.json and .gitignore when New creates an experiment** — verifies clicking `New` (or `New experiment`), entering an ID, and submitting `Create`/`Save` writes `<pack>/experiments/<id>/experiment.json` and `.gitignore` ignoring `transcript.jsonl` and `diff.patch`.
  `packages/studio/web/src/app/App.experiments.acceptance.test.tsx`

- [ ] **creates a new subfolder with copied experiment.json and .gitignore when Duplicate is used** — verifies clicking `Duplicate` on an open experiment, entering a new ID, and submitting writes `<pack>/experiments/<id>/experiment.json` and `.gitignore`.
  `packages/studio/web/src/app/App.experiments.acceptance.test.tsx`

- [ ] **refuses an id already used and does not overwrite the existing experiment folder** — verifies creating/duplicating with an existing experiment ID shows a `role="alert"` refusal and leaves the existing `experiment.json` untouched.
  `packages/studio/web/src/app/App.experiments.acceptance.test.tsx`

- [ ] **shows a line removed from the pack as missing and keeps the experiment file** — verifies an experiment whose `line` is absent from the open collection remains listed, shows the line as missing, and preserves `experiment.json` on disk.
  `packages/studio/web/src/app/App.experiments.acceptance.test.tsx`

- [ ] **validates live when switching to a station with different needs** — verifies changing the `Station` dropdown in the editor immediately validates declared/required needs and reports mismatches.
  `packages/studio/web/src/app/App.experiments.acceptance.test.tsx`

- [ ] **validates a start_sha that is not in the subject git repository** — verifies `start_sha` checked against the real `subject.repo` git repository reports a SHA/commit validation error.
  `packages/studio/web/src/app/App.experiments.acceptance.test.tsx`

- [ ] **validates undeclared needs and missing required needs** — verifies tasks declaring a need absent from the station or omitting a required station need report a validation error.
  `packages/studio/web/src/app/App.experiments.acceptance.test.tsx`

- [ ] **validates zero replicates** — verifies `replicates <= 0` reports a replicate validation error.
  `packages/studio/web/src/app/App.experiments.acceptance.test.tsx`

- [ ] **validates duplicate task ids** — verifies repeated task IDs in `tasks` report a duplicate task validation error.
  `packages/studio/web/src/app/App.experiments.acceptance.test.tsx`

## Facets

- [x] Skip `experiments/` in `packages/pipeline/src/collection/paths.ts` (`isCollectionFile`, `pipelineFolderOf`, `agentFileOf`, `isReadPath`) and `packages/studio/src/backend/watcher.ts` if watched, then rebuild `@re-cinq/floor-pipeline` in CI.
- [x] `experiment.json` schema and cell expansion (`task x arm x replicate`) in `packages/pipeline/src/experiment.ts`.
- [x] `planOf`: cells, count and estimate (waves, budget cap) in `packages/pipeline/src/experiment.ts`.
- [x] `.gitignore` (`transcript.jsonl`, `diff.patch`) writer and `plan.json` file writing.
- [x] `validateExperiment` in `packages/pipeline/src/experiment.ts`: missing line/station, human station, declared/required needs, `replicates >= 1`, unique task IDs.
- [x] Validate `start_sha` exists in the `subject.repo` git repository.
- [x] `experiment.list` request listing `experiments/<id>/` (id and line) in `packages/studio/src/backend/experiment-list-request.ts`.
- [x] (create part) Add Studio backend storage & WebSocket protocol requests for listing, reading, creating (`New`), duplicating (`Duplicate`), saving, and planning experiments under `<pack>/experiments/<id>/`, refusing duplicate IDs without overwriting.
- [x] Backend `experiment.read` request.
- [x] Backend `experiment.validate` request (problems of a posted experiment).
- [ ] Backend requests still owed: save, plan (duplicate = read then create, client side).
- [x] Studio sidebar lists the experiment folders of the open pack (`ExperimentList`, `useExperiments`).
- [x] Sidebar `New experiment` button: id textbox, `Create`, refusal in `role="alert"` (`NewExperiment.tsx`).
- [x] Duplicate: opening a listed experiment in the sidebar offers `Duplicate` (read then create, refusal in `role="alert"`).
- [ ] Editor on open: Line/Station dropdowns, missing-line notice, live validation, Plan view. Original item: Add Studio UI listing experiments in `<pack>/experiments/<id>/`, `New` / `Duplicate` flow (button matching `/^new( experiment)?$/i` or `/^duplicate$/i`, ID textbox matching `/id/i`, submit button matching `/^(create|save|duplicate)$/i`, refusal in `role="alert"`), `Line` and `Station` `<select>` comboboxes (human stations `disabled`), live editor validation, and `Plan` view showing cells, count, and estimate.
- [ ] Update docs describing the change and remove the `**Not built yet.**` mark from the corresponding sections of `docs/experiments.md` (with 100% test coverage on new code).

## Out of scope

- Running experiment cells locally or on a cluster (`#371` / later epic tickets).
- Model catalog probing / disabling unreachable models, scoring checks/acceptance/diff/judge, ranking, charts, PDF export, and the station header `Experiments · n` link.

