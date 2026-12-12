# Definition of Done

> `floor-pipeline lint --shipped <dir>` reads the host's shipped lines and agents from a directory laid out as a collection (`shippedCatalogIn` in `packages/pipeline/src/collection/lint-directory.ts`). It never reads that directory's own `floor-collection.yaml`, so neither its `host_keys` nor its `groups` are used.

**Strategy: `direct`** — `shippedCatalogIn` and `lintCommand` already exist as public entry points in `packages/pipeline/src/collection/lint-directory.ts`, so the acceptance tests call them directly against temporary directories with `floor-collection.yaml` and fail today because `shippedCatalogIn` skips `collectionSettingsIn` and `withoutReplacedFiles`.

## Done when these pass

- [x] **reads the last listed group from a shipped directory whose floor-collection.yaml names groups, leaving earlier groups out** — `shippedCatalogIn` loads `groups` from the shipped directory's `floor-collection.yaml`, drops earlier groups' files with `withoutReplacedFiles`, and keeps the winning group's agent settings and pipeline
  `packages/pipeline/src/collection/lint-directory.acceptance.test.ts`
- [x] **accepts a host key named in the shipped directory's floor-collection.yaml and drops it from the agent's settings** — `shippedCatalogIn` loads `host_keys` from the shipped directory's `floor-collection.yaml` and passes them (alongside any CLI `hostKeys`) to `agentsOverlay`
  `packages/pipeline/src/collection/lint-directory.acceptance.test.ts`
- [x] **exits 0 for an extension of an agent in a --shipped directory whose floor-collection.yaml names groups and host_keys** — `lintCommand` with `shippedDirectory` succeeds when the shipped directory relies on both `groups` and `host_keys` in its own `floor-collection.yaml`
  `packages/pipeline/src/collection/lint-directory.acceptance.test.ts`

## Facets

- [x] In `shippedCatalogIn`, call `collectionSettingsIn(root)` and combine `[...hostKeys, ...settings.hostKeys]` the same way `readCollectionDirectory` does
- [x] Filter `collectionFilesIn(root)` with `withoutReplacedFiles(files, settings.groups)` before passing `files` to `agentsOverlay` and collecting `pipelineFolderOf`
- [x] Verify existing `lint-directory.test.ts` tests and the new acceptance tests all pass

## Out of scope

- Changing `readCollectionDirectory` or `collectionOverlay`, which already read `floor-collection.yaml`
- Sharing `floor-collection.yaml` `host_keys` from the `--shipped` directory into the target collection being linted (each directory keeps its own `floor-collection.yaml`)
