# Definition of Done

> a cell of a station that produces files, such as `write` in `examples/cookbook/review-loop`, which writes `draft.md`, shows nothing of what it made. The agent writes produced files into the cell's run folder (`<cells-root>/…/rep-<n>.run/`), not into the subject checkout. So the cell's Diff on the Plan tab reads "No changes", Files on Results reads `–`, and the judge grades a draft the person cannot see.

**Strategy: `direct`** — `OpenedCell` on the Plan tab and `CellsTable` on the Results tab already render finished cells from disk and run folder state via Studio's WebSocket requests, so acceptance tests can exercise the real UI and backend directly.

## Done when these pass

- [ ] **Done cell of `write` shows Produced section under Diff on Plan and in Results** — opening a finished cell of `write` that wrote `draft.md` containing `# Retry notes` renders a `Produced` region after `Diff` on Plan and in the opened cell on Results containing `draft.md` and `# Retry notes`.
  `packages/studio/web/src/app/App.experiment-produced.acceptance.test.tsx`

- [ ] **Unwritten produced file shows `draft.md: not written`** — opening a cell whose `cell.json` has `produced: [{ name: "draft", found: false }]` renders `draft.md: not written` in the `Produced` region on both Plan and Results.
  `packages/studio/web/src/app/App.experiment-produced.acceptance.test.tsx`

- [ ] **Non-text produced file shows name and size** — opening a finished cell that wrote a 12-byte binary `preview.png` renders `preview.png` and its byte size without rendering raw binary bytes as text on both Plan and Results.
  `packages/studio/web/src/app/App.experiment-produced.acceptance.test.tsx`

## Facets

- [x] Add a backend request (e.g. `experiment.produced`) and protocol schema/client method that resolves each file `produces` declared by the cell's station, checks `cell.json` / `<cells-root>/…/rep-<n>.run/`, and returns text contents (or binary size / missing status).
- [x] Render a `CellProduced` `<section aria-label="Produced">` under `CellDiff` in `OpenedCell` (`ExperimentPlan.tsx`) showing text contents, name and size for binary/other files, and `<path>: not written` for missing/unwritten files.
- [x] Render the same `CellProduced` section in the opened cell of `CellsTable` (`ExperimentResults.tsx`).
- [x] Document the Produced section in `docs/experiments.md` (with traceability links), `packages/studio/README.md`, and step 4 of `website/src/content/docs/tutorials/compare-models-on-a-station.md`.

## Out of scope

- Changing how `Diff` or the Results `Files` column scores git working-tree patches against `reference_sha`.
- Fetching or serving produced files from remote cluster pods when no local run folder exists.
