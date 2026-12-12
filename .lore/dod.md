# Definition of Done

> `collectionView(files, hostKeys, groups = [])` in `packages/studio/src/backend/collection-view.ts` takes two string lists side by side. Swapping them compiles and silently drops both settings.

**Strategy: `direct`** — `collectionView` is exported from `packages/studio/src/backend/collection-view.ts` and `packages/studio/src/backend/index.ts`, so the acceptance test calls it directly with `{ hostKeys, groups }` and fails today against the positional `(files, hostKeys, groups)` signature.

The red bar is CI's to show: Studio tests import workspace dependencies (`@re-cinq/floor-assembly-lines`, `@re-cinq/floor-pipeline`, etc.) from built `dist/` directories, and workspace builds are disallowed in this pod; CI builds the workspaces and runs this suite in the `test @re-cinq/floor-studio 1/3`, `test @re-cinq/floor-studio 2/3`, and `test @re-cinq/floor-studio 3/3` jobs (plus `typecheck`).

## Done when these pass

- [x] **accepts hostKeys and groups in one settings object instead of positional lists** — calling `collectionView(files, { hostKeys, groups })` applies both `hostKeys` filtering and `groups` precedence without refusal.
  `packages/studio/src/backend/collection-view.acceptance.test.ts`

## Facets

- [x] Change `collectionView` in `packages/studio/src/backend/collection-view.ts` to accept an options object `{ hostKeys, groups }` (or `CollectionSettings` from `@re-cinq/floor-pipeline`) instead of positional `hostKeys, groups = []`.
- [x] Update production caller `readCollectionView` in `packages/studio/src/backend/read-collection-view.ts` to pass `{ hostKeys: [...hostKeys, ...settings.hostKeys], groups: settings.groups }`.
- [x] Update existing callers and fixtures in `packages/studio/src/backend/requests.fixtures.ts`, `packages/studio/src/backend/collection-view.test.ts`, `packages/studio/src/backend/run-preview-request.test.ts`, `packages/studio/src/protocol.test.ts`, and `packages/studio/web/src/socket/studio-connection.test.ts`.
- [x] Update the `collectionView` signature documented in `packages/studio/README.md`.

## Out of scope

- Changing `readCollectionView(dir, hostKeys)` or `readLinesOf(files, hostKeys, groups)` signatures unless needed internally for `readingOf`.
- Changing any runtime behaviour of `collectionOverlay`, `hostKeys`, or `groups` precedence.
