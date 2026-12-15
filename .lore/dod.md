# Definition of Done

> `docs/experiments.md` matches the code. The website gets a reference page and a tutorial, "Compare models on a station".

**Strategy: `mechanical`** — This ticket only updates `docs/experiments.md` and adds two documentation pages under `website/src/content/docs/`; no runtime code or schema behaviour changes, and any new test asserting on markdown files would pin source text rather than behaviour. Existing `@floor/docs-reference` unit tests, `npm run docs:check`, `npm run lint` (`re-lint/no-dead-md-links`), and the CI `website` Astro build (`starlight-links-validator`) pin word budgets, generated regions, and link integrity.

## Done when these pass

- [ ] **Word budget enforcement** — counts prose words against frontmatter `wordBudget` for every page in `website/src/content/docs/` (passes today: 4/4 tests)
  `packages/docs-reference/src/word-budget.test.ts`
- [ ] **Generated region filling** — replaces `<!-- generated:... -->` regions idempotently (passes today: 3/3 tests)
  `packages/docs-reference/src/regions.test.ts`
- [ ] **Field table formatting** — renders schema objects into markdown tables (passes today: 12/12 tests)
  `packages/docs-reference/src/field-table.test.ts`
- [ ] **JSON Schema respelling** — transforms schema field names into file spelling (passes today: 5/5 tests)
  `packages/docs-reference/src/json-schema.test.ts`
- [ ] **Docs reference and website checks** — `npm run docs:check` (`@floor/docs-reference` CLI `--check`), `npm run lint` (`re-lint/no-dead-md-links` on `docs/**/*.md`), `@floor/docs-reference` cross-package tests (`generate.test.ts`, `reference.test.ts`, `collection-rules.test.ts`), and Astro `website` build (`starlight-links-validator`) stay green in CI after `npm run build`
  `packages/docs-reference/src/cli.ts`

## Facets

- [x] Update `docs/experiments.md` so its status line, "What is stored" (`cell.json`, `checks.json`, `acceptance.json`, `reference.json`, `judge.json`, `transcript.jsonl`, `diff.patch`, `baseline/`), "Running on this machine" (`rerun_errors`, waves, `parallel`, `budget_usd`), "Running on a cluster" (fix `<agent>--<model>` vs `experiment--<id>--<station>` / `<agent>--<modelSlug>[--<effort>]` in `cluster-names.ts`, verify cluster start error and `clusters.list` wording), and "The report" (Ranking, Charts, Version, PDF, Station panel, remove stale `#376` and "Not built yet" notes; verify `#374` earlier-cells note against `models-list-request.ts` vs `earlier-cells.ts`) match the code.
- [ ] Add `website/src/content/docs/reference/experiments.md` with `wordBudget` frontmatter and `sidebar.order`, covering Studio experiments (`experiment.json`, local and cluster `runs_on`, scoring, ranking, results, PDF export, and Station panel), and link it from `website/src/content/docs/reference/studio.md`.
- [ ] Add `website/src/content/docs/tutorials/compare-models-on-a-station.md` with `title: Compare models on a station`, `wordBudget` frontmatter, and `sidebar.order`, walking a user through comparing models on a station in Studio.
- [ ] Verify `npm run docs:check`, `npm run lint`, and `npm run docs:build` pass with all links valid and all pages within `wordBudget`.

## Out of scope

- Changing experiment runtime behaviour, schemas, Studio UI, or `packages/docs-reference` schema generation (`experiment.schema.json`).
- Writing tests that assert on repository markdown or source text.
