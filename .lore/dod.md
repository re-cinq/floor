# Definition of Done

> `App.tsx` imports both, as `./Breadcrumbs` and `./breadcrumbs`. On a case-insensitive file system both specifiers resolve to the same file, so the build picks `breadcrumbs.ts` for the component import and finds no default export.

**Strategy: `mechanical`** — This is a pure file rename and import-path fix (`breadcrumbs.ts` and `breadcrumbs.test.ts` renamed so they differ from `Breadcrumbs.tsx` by more than case, e.g. `crumbs.ts` and `crumbs.test.ts`) with no runtime behaviour change, and existing tests already pin both the helpers and the rendered component. Writing a source-tree scan test over filenames would test repository layout rather than behaviour, and reproducing APFS case-insensitivity in a Vite plugin would stub the filesystem while also requiring workspace `dist/` builds disallowed in this pod (`test @re-cinq/floor-studio`, `typecheck`, and `lint` in CI build and verify the bundle).

## Done when these pass

- [ ] **crumbsOf (`breadcrumbs.test.ts` → `crumbs.test.ts`)** — pins `crumbsOf` output for a test run with an unknown run folder; passes today in this pod and must stay green under the renamed module.
  `packages/studio/web/src/app/breadcrumbs.test.ts`

- [ ] **App breadcrumbs** — pins `App` rendering `Breadcrumbs` with `crumbsOf` and `folderNameOfRun` across collection, line, start screen, and test-run screens (runs in CI `test @re-cinq/floor-studio` after `npm run build`, since `@re-cinq/floor-client` `dist/` is not built in this pod).
  `packages/studio/web/src/app/App.breadcrumbs.test.tsx`

- [ ] **Open run folder beside breadcrumbs** — pins the top bar rendering `Breadcrumbs` navigation alongside the Open run folder button (runs in CI `test @re-cinq/floor-studio` after `npm run build`).
  `packages/studio/web/src/app/App.test-run-status.test.tsx`

## Facets

- [ ] Rename `packages/studio/web/src/app/breadcrumbs.ts` so its stem differs from `Breadcrumbs.tsx` by more than case (for example `crumbs.ts`, matching the kebab-case helper convention).

- [ ] Rename `packages/studio/web/src/app/breadcrumbs.test.ts` to match (for example `crumbs.test.ts`) and update its import.

- [ ] Update the `./breadcrumbs` imports in `packages/studio/web/src/app/Breadcrumbs.tsx` and `packages/studio/web/src/app/App.tsx` to point to the renamed module.

- [ ] Verify `@re-cinq/floor-studio` builds (`npm run build`), typechecks (`npm run typecheck`), lints (`npm run lint`), and passes all existing breadcrumb and studio tests.

## Out of scope

- The `lightningcss-darwin-arm64` missing optional-dependency note on Apple Silicon Macs.

- Adding a repo-wide lint rule or CI check for case-insensitive filename collisions (`packages/studio/web/src/app/breadcrumbs` is the only stem collision in `packages/` and `apps/`).

- Changing breadcrumb behaviour, types (`Crumb`, `TrailInput`), helper names (`crumbsOf`, `folderNameOfRun`), or `.breadcrumbs` CSS selectors in `packages/studio/web/src/app/shell.module.css`.
