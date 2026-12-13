# Definition of Done

> After this ticket a model reads each finished cell and grades it, for the part of quality that checks cannot see.

**Strategy: `direct`** — Studio already has the WebSocket request seams (`experiment.validate`, `experiment.run_cell`, `experiment.results`) and the Results tab UI, so the acceptance tests call those entry points directly and fail because judge scoring, `judge.json`, `experiment.judge_cell`, and the Judge UI are not built yet.

## Done when these pass

- [ ] **judges a done cell via agentCommand in a removed empty temp dir, skips run records, includes required prompt parts without the arm model, writes judge.json, and keeps cell cost apart** — covers `judge` with `effort`, `agentCommand` with `acceptEdits` in an empty removed temp folder, no run record, prompt contents (station description, file/value/named git needs, outcome, answer, file produces, agent diff, reference diff, no arm model), `judge.json` beside `cell.json`, `cell.json` `cost_usd` untouched, and `judge_cost_usd` in `experiment.results`.
  `packages/studio/src/backend/experiment-judge.acceptance.test.ts`

- [ ] **omits closeness without reference_sha, cuts diffs over 100 000 chars, retries once summing cost on bad or fenced replies, and records error on two bad replies or grade 7** — covers tasks without `reference_sha` (no reference prompt section or `closeness`), 100 000 char diff truncation with notice, retry once with refusal reason and fenced JSON parsing via `mockAnswerOf`-style extraction, summed `cost_usd`, grade `7` rejected as invalid, and two bad replies writing `error` to `judge.json` without changing `cell.json`.
  `packages/studio/src/backend/experiment-judge.acceptance.test.ts`

- [ ] **runs no judge when judge is omitted or cell errors, records errors on non-zero exit or 10-minute timeout, and validates judge model availability** — covers optional `judge` in `experimentSchema`, skipping judge on missing `judge` or `error` cells, `validateExperiment` / `experiment.validate` reporting `the judge <model> cannot run here: <reason>`, and non-zero exit or 10-minute timeout (`600_000` ms via `setTimeout`) stopping the judge and writing `error` to `judge.json`.
  `packages/studio/src/backend/experiment-judge.acceptance.test.ts`

- [ ] **re-judges an errored cell on experiment.judge_cell, replaces judge.json, keeps cell.json byte-for-byte identical, and updates experiment.results** — covers `experiment.judge_cell` replacing an `error` `judge.json` with grades, leaving `cell.json` byte-for-byte unchanged, pushing `experiment.cell`, and updating `experiment.results`.
  `packages/studio/src/backend/experiment-judge.acceptance.test.ts`

- [ ] **shows Judge mean, error, and dash in Results, total judge cost on its own line, cell grades and rationale or error when opened, and replaces error with grades on Judge again** — covers the Results table `Judge` column, total judge cost line, opening a cell to view individual grades, rationale or error, and judge cost, and clicking "Judge again" to send `experiment.judge_cell` and persist the updated grades.
  `packages/studio/web/src/app/App.experiment-judge.acceptance.test.tsx`

## Facets

- [x] Make `judge` optional with optional `effort` in `experimentSchema` (`packages/pipeline/src/experiment.ts`) and add judge model availability validation (`the judge <model> cannot run here: <reason>`) in `experiment-problems.ts`.
- [x] Judge model availability validation (`the judge <model> cannot run here: <reason>`) in `experiment-problems.ts` (split from the schema facet).
- [x] Add pure `judgePromptOf(input)` building the grading prompt (station description, needs with git needs named only, outcome, final answer, file produces, agent diff and optional reference diff each cut to 100 000 chars with notice, never naming the arm model, requesting one JSON object).
- [x] Add judge runner and reply parser (`correctness`, `completeness`, optional `closeness` 1..5, `rationale`; fenced/unfenced JSON; retry once with refusal reason summing `cost_usd`; 10-minute timeout via `setTimeout` cancelling the process; empty temp cwd removed afterwards; no run record; non-zero/start/timeout/parse failures written as `error` in `judge.json`).
- [x] Wire judge scoring into `experiment.run_cell` for `done` cells (and leftover `done` cells missing `judge.json` on `experiment.results`), add `judge` to `CellResult` and `judge_cost_usd` to `experiment.results` in `protocol.ts` and `experiment-results-request.ts`, and add `experiment.judge_cell` handler without ever mutating `cell.json`.
- [ ] Judge `done` cells that Studio stopped before judging (no `judge.json`) when `experiment.results` is next read, as `scoreLater` does for acceptance.
- [ ] Update `ExperimentResults.tsx` with the `Judge` column (mean to 1 decimal, `error`, `–`), total judge cost line, expandable/opened cell details (grades, rationale/error, judge cost), and "Judge again" action on errored cells.
- [ ] Update `packages/studio/README.md` and `docs/experiments.md` to link built judge claims to tests.

## Out of scope

- Budget cap across cells and judge runs (belongs to #376).
- Running all cells or waves in a loop (#376).
- Editing `judge` inside `ExperimentEditor.tsx` (not requested in this ticket).
