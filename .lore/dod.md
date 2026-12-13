# Definition of Done

> An experiment can only say it runs on this machine. After this ticket its Edit tab also offers the clusters of the floors you know, and the model list follows the chosen one. Running a cell there comes with #386.

**Strategy: `direct`** — Studio already exposes real entry points through `startedStudio`/`openClient` for backend protocol requests and `openPage`/`<App />` for the Edit and Plan tabs, so the acceptance tests exercise the real WebSocket handlers, `experimentSchema`, `floors.json` config reading, HTTP floor queries, and UI components directly.

## Done when these pass

- [ ] **lists floors and clusters from floors.json, marks claims within 10 s live, reports unreachable or unset-token floors, and handles missing or malformed floors.json** — reads `$XDG_CONFIG_HOME/floor-studio/floors.json`, queries real HTTP `/version` and `/workers` in parallel, marks `cluster:<id>` claims within 10 s live, reports unreachable or unset-token floors without requesting unset ones, handles missing or malformed `floors.json`, and keeps tokens out of frames.
  `packages/studio/src/backend/runs-on.acceptance.test.ts`

- [ ] **builds models.list for a cluster from its catalog with cluster source first, marks unoffered models unavailable regardless of PATH, and keeps models available when catalog is null or vendor errors** — scopes `models.list` to a cluster's `ModelCatalogStatus`, puts `"cluster"` first in `sources`, marks unlisted models `"<cluster> does not offer it"`, and keeps vendor models available when catalog is `null` or the vendor has an `error`.
  `packages/studio/src/backend/runs-on.acceptance.test.ts`

- [ ] **saves local or floor/cluster runs_on, refuses invalid text, validates cluster floor and remote repo URL, and refuses experiment.run_cell on a cluster without writing cells** — enforces `"local"` or `{ floor, cluster }` in `experimentSchema`, reports `floor <name> is not in floors.json` and local-path repo errors on `experiment.validate`, skips `start_sha` git checks for remote URLs, and refuses `experiment.run_cell` with `"running on a cluster is not built yet"` without writing cells.
  `packages/studio/src/backend/runs-on.acceptance.test.ts`

- [ ] **lists clusters with live/stale states and floor problems, updates models while keeping ticks, saves runs_on across reloads, disables Plan runs, shows not found when unlisted, and sends no floor tokens to the page** — renders the Edit tab "Runs on" select and floor problems, disables stale clusters, re-requests `models.list` on change while preserving ticked arms, saves `runs_on`, disables Plan Run buttons, shows `<floor> / <cluster> · not found` when unlisted, and leaks no tokens in WebSocket frames.
  `packages/studio/web/src/app/App.runs-on.acceptance.test.tsx`

## Facets

- [x] Update `experimentSchema` (`runs_on` union of `"local"` and `{ floor, cluster }`) and skip `shaProblemsOf` / add cluster floor and remote URL validation (`https://`, `ssh://`, `git@`) in `packages/pipeline` and `packages/studio`.
- [x] `experiment.validate` cluster problems (floor not in floors.json, local-path repo; no sha check for URL) with a `floors.json` name reader (`floors-file.ts`).
- [x] Add `floors.json` reader (`$XDG_CONFIG_HOME/floor-studio/floors.json`) and `clusters.list` protocol schema, backend handler (parallel 5 s timeouts via `floorClientOf`), and `StudioConnection.listClusters()` method.
- [x] Extend `models.list` protocol schema, backend handler, and `ModelRow` (`"cluster"` source first, catalog availability and null/vendor-error fallback) to accept optional `runs_on`.
- [x] Refuse `experiment.run_cell` on cluster experiments with `"running on a cluster is not built yet"`.
- [x] Disable Plan tab Run buttons (`Start` and per-cell `Run`) when `runs_on` is a cluster.
- [x] Add Edit tab "Runs on" select (`This machine`, `<floor> / <cluster>`, disabled `<floor> / <cluster> · last seen <time>`, `<floor> / <cluster> · not found`), floor problem lines, model refresh preserving ticked arms, and `Save` writing `runs_on`.
- [x] Update `packages/studio/README.md` and `docs/experiments.md` to document `clusters.list`, `models.list` `runs_on`, and Edit/Plan screen changes, linking built claims to the passing tests.

- [x] `experiment.start` refuses a cluster experiment with `running on a cluster is not built yet` before any checkout (test-gaps item 1).

## Out of scope

- Dispatching or running experiment cells on a cluster (#386).
- Modifying the floor server itself.
- Local model list from earlier cells (#374).
