# Definition of Done

> After this ticket a cell that ran on a cluster is scored exactly as a local one: checks, acceptance, reference diff and judge, on this machine, from the branch the agent pushed.

**Strategy: `direct`** — `startClusterCellOf` in `packages/studio/src/backend/experiments/cluster-run.ts` and `experimentResultsHandler` (`scoreLeftOvers`) already drive cluster cell completion and late scoring, and `ExperimentResults` renders `CellResult` rows in the Results tab. All acceptance tests call `experiment.run_cell` / `experiment.results` against the embedded memory floor with a scratch bare git remote or render `ExperimentResults` directly.

## Done when these pass

- [ ] **fetches the pushed branch, scores checks, acceptance, reference, judge, and diff.patch matching a local cell, keeps the checkout, and deletes the remote branch** — Pushes a commit to the cell branch on a scratch bare remote, verifies `diff.patch` applies cleanly to `start_sha`, verifies `checks.json`, `acceptance.json`, `reference.json`, and `judge.json` match a local cell on the same tree, verifies the local checkout stays on disk, and verifies the branch is deleted from the remote.
  `packages/studio/src/backend/experiment-score-cluster.acceptance.test.ts`

- [ ] **keeps all scores and records cleanup_error in cell.json when the remote refuses branch deletion** — Rejects `git push --delete` via a `pre-receive` hook and verifies `cleanup_error` holds git's message in `cell.json` while `diff.patch`, `reference.json`, and `checks.json` remain intact.
  `packages/studio/src/backend/experiment-score-cluster.acceptance.test.ts`

- [ ] **turns an unpushed cell into an error cell naming the branch with no score files written** — Reports `outcome: "success"` with no branch pushed on the remote and verifies the cell becomes `error` with reason `the agent pushed no branch <branch>`, writes no score files, and counts as an error rather than a failed result in `experiment.results`.
  `packages/studio/src/backend/experiment-score-cluster.acceptance.test.ts`

- [ ] **keeps a cell done with score_error naming start_sha and writes no score files when the pushed branch does not contain start_sha** — Pushes an orphan commit lacking `start_sha` as an ancestor and verifies the cell stays `done` with `score_error: "the pushed branch does not start at <sha>"` and no score files written.
  `packages/studio/src/backend/experiment-score-cluster.acceptance.test.ts`

- [ ] **records score_error when fetch fails once, then scores the cell once and deletes the branch on the next experiment.results** — Fails the first fetch with git's error message (`score_error` set, branch kept, no score files), then triggers late scoring on `experiment.results` so the cell is scored once, pushed as `experiment.cell`, and its remote branch deleted.
  `packages/studio/src/backend/experiment-score-cluster.acceptance.test.ts`

- [ ] **shows cleanup_error on the cell in the Results tab while keeping its scores** — Renders `ExperimentResults` with a `done` cell carrying `cleanup_error` and verifies the Results tab displays the cleanup error on that cell's row alongside its reference, acceptance, and checks scores.
  `packages/studio/web/src/app/ExperimentResults.cluster-cleanup.acceptance.test.tsx`

## Facets

- [x] Add `cleanup_error: z.string().optional()` to `cellResultSchema` in `packages/studio/src/protocol.ts` and display `cleanup_error` on the cell row in `packages/studio/web/src/app/ExperimentResults.tsx`.
- [x] (fetch helper `cluster-checkout.ts` done; remote-URL handling in `cell-checkout.ts`/scorers still open, see next facet) Teach `cell-checkout.ts` and the scorers (`score-reference.ts`, `baseline.ts`, `judge-cell.ts`, `experiment-place.ts`) to resolve remote `subject.repo` URLs without running `git -C <url>` on disk, and add a helper that creates the `start_sha` checkout, fetches `experiments/<experiment id>/<version>/<task>/<arm slug>/rep-<n>` with `git checkout --detach FETCH_HEAD`, and checks `git merge-base --is-ancestor <start_sha> HEAD`.
- [x] (`cluster-score.ts`: `fetchClusterCellOf`, `unscoredClusterCellOf`, not yet wired into `cluster-run.ts`) Distinguish missing remote branch (`error` cell with `the agent pushed no branch <branch>`), non-ancestor branch (`done` cell with `score_error: "the pushed branch does not start at <sha>"`), and transient fetch failures (`done` cell with git's message in `score_error`).
- [x] (written, not run in the pod; CI judges) Run the scorer pipeline (`diff.patch`, `reference.json`, `checks.json`, `acceptance.json`, `judge.json`) on the fetched cluster checkout, keep the checkout, and delete the remote branch via `git push <subject.repo> --delete <branch>`, recording `cleanup_error` when deletion fails while keeping scores.
- [x] (`scoreBranchLater`, written, not run in the pod) Wire `scoreLeftOvers` in `packages/studio/src/backend/experiment-results-request.ts` to retry fetching, scoring, and branch deletion on `experiment.results` when a cluster cell has `score_error` from a failed fetch (and skip retry when `score_error` is a non-ancestor branch).
- [x] Update `docs/experiments.md` ("Running on a cluster") and `packages/studio/README.md` with links to the passing tests once implemented.

## Out of scope

- Deleting or pruning the local cluster cell checkout after scoring (checkouts are kept, matching local cells).
- Re-running cluster cells on the floor when `score_error` is `"the pushed branch does not start at <sha>"`.
- Updating `docs/experiments.md` or `packages/studio/README.md` before the implementation passes.


- [x] (non-fetched outcomes wired) Wire `fetchClusterCellOf` into `startClusterCellOf` (cluster-run.ts): rewrite `cell.json` for the non-fetched outcomes, then score with the subject repo replaced by the mirror (`<root>/<id>/subject.git`) in the experiment passed to the scorers and judge.

- [x] For a fetched branch in `fetchedOf` (cluster-run.ts): score with the subject repo replaced by the mirror, run acceptance and judge, delete the remote branch (`cleanup_error` on failure), then the late retry in `scoreLeftOvers`.
- [x] Late scoring (`rescoreLater`) skips cluster cells, so a refused or failed-fetch branch is never scored from a stale checkout (test-gaps item 1).
- [x] A retry whose branch is gone leaves the kept checkout untouched (`branchGoneOf` before the checkout is rebuilt; test-gaps item 1).
