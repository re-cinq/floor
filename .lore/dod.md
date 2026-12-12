# Definition of Done

> `collectionSettingsIn(root)` in `packages/pipeline/src/collection/collection-settings.ts` reads `floor-collection.yaml` with `.catch(() => "")`. Any read error, not only a missing file, is taken as "no settings". A file the process may not read, or a directory of that name, gives no `host_keys` and no `groups`, with no word.
>
> **Expected:** a missing file (`ENOENT`) means no settings; any other error is a refusal naming the file and the error.

**Strategy: `direct`** — `collectionSettingsIn(root)` is already an exported async function in `packages/pipeline/src/collection/collection-settings.ts`, and its callers (`hostKeysIn`, `readCollectionDirectory`, `lintCommand`) propagate errors it throws. The acceptance tests can call `collectionSettingsIn(root)` directly against real filesystem failure modes (`EACCES` and `EISDIR`) today and fail on the swallowed-error behaviour.

## Done when these pass

- [ ] **refuses a floor-collection.yaml the process may not read, naming the file and the error** — `collectionSettingsIn(root)` rejects with an error naming `floor-collection.yaml` and `EACCES` instead of returning empty settings when the file is unreadable (`chmod 0o000`)
  `packages/pipeline/src/collection/collection-settings.acceptance.test.ts`

- [ ] **refuses a directory named floor-collection.yaml, naming the file and the error** — `collectionSettingsIn(root)` rejects with an error naming `floor-collection.yaml` and `EISDIR` instead of returning empty settings when `floor-collection.yaml` is a directory
  `packages/pipeline/src/collection/collection-settings.acceptance.test.ts`

## Facets

- [ ] Narrow the `readFile` `.catch(...)` in `collectionSettingsIn` to return `""` only when the error is `ENOENT`, and otherwise throw an `Error` (via `enforce`) naming `floor-collection.yaml` and the underlying error message
- [ ] Add a unit test in `packages/pipeline/src/collection/collection-settings.test.ts` verifying that `collectionSettingsIn` still returns `{ hostKeys: [], groups: [] }` when `floor-collection.yaml` is missing (`ENOENT`)

## Out of scope

- Changing how `readCollectionDirectory` or `lintCommand` surfaces `collectionSettingsIn` failures (e.g., turning thrown settings refusals into `CollectionOverlay.refused` entries)
- Catching or changing read error handling in `collectionFilesIn` or `packages/studio/src/backend/test-run-snapshot.ts`
