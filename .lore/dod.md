# Definition of Done

> The experiment editor cannot choose models yet. After this ticket its Edit tab lists the models this machine can run, and the ticked ones are the experiment's arms.

**Strategy: `direct`** — The seams already exist: `validateExperiment` in `packages/pipeline/src/experiment.ts`, the WebSocket request table and `startStudio` backend in `packages/studio/src/backend/`, and `ExperimentEditor` / `ExperimentPlan` inside `App`.

The `packages/pipeline` test ran red directly in this pod. The `packages/studio` red bar is CI's to show (`test @re-cinq/floor-studio 1/3`, `test @re-cinq/floor-studio 2/3`, `test @re-cinq/floor-studio 3/3`), because `packages/studio` imports workspace dependencies through built `dist/` exports (`npm run build`), which cannot run in this pod.

## Done when these pass

- [x] **reports pick at least one model when arms is empty and `<model>` is picked twice only when model and effort match** — pins `validateExperiment` rejecting empty `arms` and duplicate `(model, effort)` pairs while allowing the same model with distinct efforts
  `packages/pipeline/src/experiment-models.acceptance.test.ts`
- [ ] **builds models.list from cli, agent, prices, and readable experiments, sorted by vendor and model with availability and efforts** — pins `models.list` reading `codex debug models` (`visibility: "list"` only, ignoring failed CLI exits), agent `model`/`model_fallback`, first-agent-by-name `prices`, readable `experiments/*/experiment.json` arms (ignoring unreadable ones), `clis` on `hostPathOf(context)`, vendor/model sorting, `efforts`, and `unavailable` reasons
  `packages/studio/src/backend/models-list.acceptance.test.ts`
- [ ] **refuses experiment.plan for empty or duplicate arms and lists missing-price arm models in Plan.estimate.unpriced** — pins `experiment.plan` refusal on `pick at least one model` / `<model> is picked twice` and `Plan.estimate.unpriced` listing arm models absent from agent `prices`
  `packages/studio/src/backend/models-list.acceptance.test.ts`
- [ ] **lists models with prices and availability, updates cell count on tick/add/refresh, and marks cost-missing arms on Plan** — pins the Edit tab `Models` group (checkboxes, `"agent's model"`, prices/`unpriced`, disabled unavailable rows with reason, cell count equation, `Add a model`, `Refresh` keeping ticks, unsaved-edits notice on Plan, and `No price for ...: their cost is not known` after save)
  `packages/studio/web/src/app/App.model-picker.acceptance.test.tsx`
- [ ] **saves ticked arms with effort while keeping untouched fields, and reports pick at least one model when all are unticked** — pins `Save` disabled state, `experiment.save` persisting edited `arms` with `effort` without clobbering unedited fields, and live `pick at least one model` validation when all checkboxes are cleared
  `packages/studio/web/src/app/App.model-picker.acceptance.test.tsx`

## Facets

- [x] Add `pick at least one model` and `<model> is picked twice` rules to `validateExperiment` in `packages/pipeline/src/experiment.ts`
- [x] Add `unpriced: string[]` to `Plan.estimate` in `packages/pipeline/src/experiment.ts` (populated by `experimentPlanHandler`)
- [x] Add `models.list` request/response schemas in `packages/studio/src/protocol.ts`, `modelsListHandler` in `packages/studio/src/backend/`, `StudioConnection.listModels()`, and `Plan.estimate.unpriced` population in `experimentPlanHandler`
- [x] Record in `docs/decisions.md` that `claude` and `gemini` have no command listing models and therefore add no `cli` rows
- [ ] Build the `Models` picker group, Effort selector, `Add a model`, `Refresh`, cell count line, and `Save` primary button in `ExperimentEditor`, plus unsaved-edit and unpriced-model notices in `ExperimentPlan`
- [ ] Update `packages/studio/README.md` (frames and screens) and `docs/experiments.md` (move built items out of "not built yet" and link each claim to its passing test)

## Out of scope

- Running experiments (`experiment.start`, #376) or comparing results
- Cost-per-cell estimation beyond surfacing `Plan.estimate.unpriced`
- Editing task lists, replicates, parallel count, budget, or judge in `ExperimentEditor`
