# Definition of Done

> The store's `producedKind` (open-visit.ts) takes the first declared produce of a name, not the last, so a fan-out collect can read the wrong kind.

**Strategy: `direct`** — `RunStore.openVisit` (via `OpenVisitResolver.collectReaders` and `producedKind` in `packages/store/src/open-visit.ts`) is already exposed through `describeOnEachStore` with real `definitions`, `runs`, and `blobs` stores.

## Done when these pass

- [ ] **reads a collected output as a file when its produce name is declared as value then file, and reads an undeclared name as a value** — opening a join visit that collects `x` from a station declaring `x` first as `value` and second as `file` reads each branch's blob contents instead of its raw hash, while an undeclared produce `extra` still reads as a value
  `packages/store/src/open-visit-collect-kind.acceptance.test.ts`

- [ ] **reads a collected output as a value when its produce name is declared as file then value** — opening a join visit that collects `x` from a station declaring `x` first as `file` and second as `value` reads each branch's reported string directly instead of looking up a blob
  `packages/store/src/open-visit-collect-kind.acceptance.test.ts`

## Facets

- [x] Replace `produces.find(...)` with `produces.findLast(...)` in `producedKind` (`packages/store/src/open-visit.ts`), matching `kindOf` in `packages/assembly-lines/src/bag.ts`
- [ ] Run the acceptance tests (and store tests after building `@re-cinq/floor-contracts` and `@re-cinq/floor-assembly-lines` in CI/dev) to verify both `memory` and `postgres` stores pass

## Out of scope

- Changing `kindOf` in `packages/assembly-lines/src/bag.ts`, which already uses `findLast`
- Changing station validation (`specs/definitions/spec.md` explicitly allows two produces of the same name)
- Modifying `specs/definitions/spec.md`, whose prose hashes are checked by `spec-proof links` against `specs/definitions/writing.maude`
