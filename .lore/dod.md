# Definition of Done

> an experiment made with New in Studio cannot be saved from Studio. The Edit tab edits only the line, the station, the models and Runs on. The spec's "form with the JSON under it" (docs/experiments.md, "Experiment file") was never built, so the page has no way to set `subject`, `tasks` or `judge`. New fills those in with values that `experimentSchema` refuses (`packages/studio/web/src/app/NewExperiment.tsx`, `skeletonOf`):
> - `subject.repo` is `""`, and the schema needs at least 1 character;
> - `judge` is `{ model: "" }`, and the schema needs a model when `judge` is present.

**Strategy: `direct`** — The UI and backend seams (`NewExperiment.tsx`, `ExperimentEditor.tsx`, `use-experiment-edit.ts`, `JsonEditor.tsx`, `experiment.create`, `experiment.validate`, `experiment.save`, and `experiment.plan`) already exist, so acceptance tests drive `App` against a real Studio backend and fail on the missing defaults and JSON editor.

## Done when these pass

- [ ] **creates from the sidebar with the first line's first agent station and no judge** — New from the sidebar seeds `station` to the first line's first agent station (skipping any human station) and leaves `judge` out of `experiment.json`.
  `packages/studio/web/src/app/App.experiment-json.acceptance.test.tsx`

- [ ] **saves a New experiment after filling subject.repo in the JSON and ticking a model, syncing arms into the JSON** — Filling `subject.repo` in the JSON editor, ticking a model in `Models` (which updates `arms` in the JSON), and clicking Save writes `experiment.json` with that repo and arm and no `judge`.
  `packages/studio/web/src/app/App.experiment-json.acceptance.test.tsx`

- [ ] **saves subject, task, judge, and line edited in the JSON, syncs the Line dropdown, and plans 1 cell per arm** — Editing `line`, `station`, `subject`, `tasks`, and `judge` in the JSON updates the `Line` dropdown, saves them to `experiment.json`, and Plan shows 1 cell per arm.
  `packages/studio/web/src/app/App.experiment-json.acceptance.test.tsx`

- [ ] **disables Save, names the problem, and writes nothing on unparseable JSON or empty judge.model** — Unparseable JSON or schema-invalid JSON such as `judge: { model: "" }` keeps Save disabled, shows the error in the Problems list, and leaves `experiment.json` untouched.
  `packages/studio/web/src/app/App.experiment-json.acceptance.test.tsx`

## Facets

- [ ] Update `skeletonOf` in `packages/studio/web/src/app/NewExperiment.tsx` to set `station` to the first line's first agent station (`""` if none) and omit `judge`.
- [ ] Add editable JSON state to `useExperimentEdit` (`packages/studio/web/src/app/use-experiment-edit.ts`), keeping form fields (`line`, `station`, `arms`, `runs_on`) and JSON text in sync, tracking parse errors and schema refusals so Save stays disabled when invalid, and merging form fields into parsed JSON on Save.
- [ ] Render `JsonEditor` under the form in `ExperimentEditor.tsx` above the `Problems` list and `Save` button.
- [ ] Document and link the Edit tab's JSON editor and New defaults in `docs/experiments.md` and `packages/studio/README.md`, and verify the tutorial `website/src/content/docs/tutorials/compare-models-on-a-station.md` matches.

## Out of scope

- Adding dedicated form fields for `subject`, `tasks`, or `judge` beyond the JSON editor under the form.
- Changing `experimentSchema` or backend `experiment.create` / `experiment.save` validation rules.
