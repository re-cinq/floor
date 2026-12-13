# Experiments

This page is the spec, and most of it is not built yet. A statement linked to a test is built; the rest is the plan. Whoever builds a part links it.

An experiment answers one question: which model makes this station work best for the money? Studio runs one agent station alone, many times, against a repository pinned to one commit, with a different model each time. It scores every run and keeps the results as JSON beside the lines, then shows charts and a report that exports to PDF.

Screen previews, with sample data: https://claude.ai/artifact/RVHzve7z7tzHaovZNzuhJy

## Terms

- **Experiment**: one folder, `experiments/<id>/` in the pack, holding `experiment.json` ([validated by writes the experiment.json of a new experiment with its id](../packages/studio/src/backend/experiment-create-request.test.ts#L19)). An id already used is refused ([validated by refuses an id already used, naming it](../packages/studio/src/backend/experiment-create-request.test.ts#L35)), and its `experiment.json` stays as it was ([validated by leaves the experiment.json of an id already used untouched](../packages/studio/src/backend/experiment-create-request.test.ts#L43)). The results will go in the same folder, and a station can have any number of experiments.
- **Task**: fixed inputs for the station. A task has a `start_sha`, the need values, and an optional `reference_sha`, `acceptance` test files and `expected_outcome`. Whatever an earlier station would produce is given as a fixture, so only this station runs.
- **Arm**: one model, with an optional effort.
- **Cell**: one task × one arm × one replicate ([validated by expands the file into one cell for each task, arm and replicate](../packages/pipeline/src/experiment.test.ts#L30)). Each cell will be one single-station run.
- **Station version**: a short hash of the agent file, its `.extra.md` and the station's node in the line (its needs, produces and outcomes). Cells are stored under it, so two versions are never ranked together. A change to the agent file, its `.extra.md` or the node makes a new version ([validated by changes station_version when the station prompt, setting, extra, needs, produces, or outcomes change, and keeps it when another node changes](../packages/studio/src/backend/experiment-run-cell.acceptance.test.ts#L299)); a change to another station does not. `experiment.results` answers the station's version now and its cells, or those of the newest version that has some when it has none ([validated by tracks current and shown versions across station edits, unrelated edits, and a removed line, and updates experiment.list state](../packages/studio/src/backend/experiment-results.acceptance.test.ts#L131), [validated by shows the current version's cells, and lists its versions newest first](../packages/studio/src/backend/experiment-results-request.test.ts#L43)).

## The experiment file

```json
{
  "id": "draft-models",
  "line": "review-loop",
  "station": "draft",
  "runs_on": "local",
  "subject": {
    "repo": "~/src/sample-repo",
    "setup": "npm ci",
    "checks": [{ "name": "test", "command": "npm test", "timeout_minutes": 15 }]
  },
  "tasks": [{ "id": "t-93", "start_sha": "<sha>", "needs": { "ticket": { "file": "tasks/93.md" }, "repo": { "git": "subject" } }, "reference_sha": "<sha>", "acceptance": ["test/cart.test.ts"], "expected_outcome": "success" }],
  "arms": [{ "model": "claude-sonnet-5-5" }, { "model": "gpt-6", "effort": "high" }],
  "replicates": 3,
  "parallel": 2,
  "budget_usd": 50,
  "judge": { "model": "claude-opus-5-5" },
  "ranking": { "weights": { "quality": 6, "cost": 2, "time": 2 }, "quality": { "success": 0.7, "judge": 0.3 } }
}
```

Studio checks the file against the open collection: the line and the station exist, the station is not human, each task gives the needs the station requires and no others, there is at least one replicate, and no task id is used twice ([validated by names each way the file disagrees with the open collection, and passes a file that agrees](../packages/pipeline/src/experiment.test.ts#L97)). Each `start_sha` is a commit of the subject repo ([validated by names a start_sha that is not a commit of the subject repository](../packages/pipeline/src/experiment.test.ts#L186)). The editor reports a line that left the pack as missing, and the file keeps it ([validated by shows a line removed from the pack as missing and keeps the experiment file](../packages/studio/web/src/app/App.experiments.acceptance.test.tsx#L189)). A task with `acceptance` files needs a `reference_sha` and the subject an `acceptance_command`, and each is a file of the `reference_sha`, not a folder ([validated by names a blank path, a folder, a path outside the repository and a missing file, passes one with a space, and asks git once for them all](../packages/pipeline/src/experiment.test.ts#L155)) ([validated by names a task with acceptance files and no reference_sha, no acceptance_command, or a file missing from reference_sha](../packages/pipeline/src/experiment.test.ts#L125)). Plan is refused while a problem remains ([validated by refuses the plan of alpha with 0 replicates, naming the problem, and writes no plan.json](../packages/studio/src/backend/experiment-plan-request.test.ts#L86)).

`setup` runs once for each task and `start_sha`, and every arm reuses the result ([validated by runs one cell on an isolated pinned checkout, caches setup per task, writes cell.json and transcript.jsonl, and leaves the subject repository and agent file untouched](../packages/studio/src/backend/experiment-run-cell.acceptance.test.ts#L139)). A `git` need set to `"subject"` is the cell's own checkout. A need file that leaves the experiment folder is refused ([validated by refuses duplicate runs, unknown cells, escaping needs, non-git subject repos, instruction files above cells, and failing setup](../packages/studio/src/backend/experiment-run-cell.acceptance.test.ts#L279)). Not built yet: the ranking defaults will be loop-bench's.

The acceptance files of a task are taken from its `reference_sha` and run with the subject's `acceptance_command`, where `{files}` is each file quoted for the shell. They run once at the start commit, even for cells that end together ([validated by runs the files once for two cells of one task that ask at the same time](../packages/studio/src/backend/experiments/baseline.test.ts#L91)), and the result is kept in `baseline/<task>.json` while the start, the reference, the files and the command are the same ([validated by reuses baseline/<task>.json across cells of one task and check_tasks, re-runs when reference_sha changes, reports non-red tasks in check_tasks, and passes spaced filenames as one argument](../packages/studio/src/backend/experiment-acceptance.acceptance.test.ts#L58)). After a cell they run on a copy of the agent's tree, replacing any file the agent wrote at the same path, and `acceptance.json` says `red_on_base`, `green_after`, `passed`, `tail` and `timed_out`; a task with no `acceptance` writes none, and the agent never sees the files or the `reference_sha` ([validated by scores red-on-base/green-after as passed, unchanged tree as failed, forged acceptance file against reference_sha, task without acceptance without acceptance.json, keeps the acceptance file and reference_sha out of the cell checkout, and removes scoring copies](../packages/studio/src/backend/experiment-acceptance.acceptance.test.ts#L21)). A run has 15 minutes ([validated by gives a command 15 minutes when no limit is named](../packages/studio/src/backend/experiments/acceptance-run.test.ts#L65)); at its limit the command and everything it started are stopped ([validated by ends at its limit a command that %s, and leaves nothing running](../packages/studio/src/backend/experiments/acceptance-run.test.ts#L55)), and so are they when Studio closes ([validated by stops the acceptance tests it is running when Studio closes, and writes no score for them](../packages/studio/src/backend/experiment-acceptance-late.test.ts#L86)). A cell that Studio stopped before scoring is scored when its results are next read, while its checkout is still there ([validated by is answered at once without it, scored once for two reads, and pushed with acceptance passed](../packages/studio/src/backend/experiment-acceptance-late.test.ts#L41)). A cell whose tests could not run keeps its result ([validated by keeps a done cell whose acceptance tests could not run, and says why in acceptance_error until Studio restarts](../packages/studio/src/backend/experiment-acceptance-late.test.ts#L75)), and the Results tab says why ([validated by says in Files and Acceptance why a cell could not be scored, and in Outcome why a cell ended in an error](../packages/studio/web/src/app/ExperimentResults.test.tsx#L67)). Plan has a quiet Check tasks button that warns of each task whose acceptance tests already pass at the start, and the Results table has an Acceptance column: `passed`, `failed`, `task not valid` or `–` ([validated by checks tasks for start-red warnings while keeping Run working, and shows passed, failed, task not valid, and – in the Acceptance column of Results before and after reload](../packages/studio/web/src/app/App.experiment-acceptance.acceptance.test.tsx#L20)).

The setup page fills Line and Station from the open collection. A human station is listed but disabled ([validated by fills Line and Station dropdowns from the open collection and disables human stations](../packages/studio/web/src/app/App.experiments.acceptance.test.tsx#L58)).

The Edit tab lists the models this machine can run, built afresh by `models.list` from the CLIs on the PATH, the pack's agent files and price lists, and the arms of earlier experiments, sorted by vendor and model; a model no runner can reach is disabled with its reason ([validated by builds models.list from cli, agent, prices, and readable experiments, sorted by vendor and model with availability and efforts](../packages/studio/src/backend/models-list.acceptance.test.ts#L80)). The ticked models are the experiment's arms, with their effort, and the cell count follows the ticks ([validated by lists models with prices and availability, updates cell count on tick/add/refresh, and marks cost-missing arms on Plan](../packages/studio/web/src/app/App.model-picker.acceptance.test.tsx#L156)). Save writes them and keeps the fields the editor does not show; unticking every model reports `pick at least one model` ([validated by saves ticked arms with effort while keeping untouched fields, and reports pick at least one model when all are unticked](../packages/studio/web/src/app/App.model-picker.acceptance.test.tsx#L199)). Plan is refused on empty or duplicate arms and names the models no agent prices ([validated by refuses experiment.plan for empty or duplicate arms and lists missing-price arm models in Plan.estimate.unpriced](../packages/studio/src/backend/models-list.acceptance.test.ts#L196)).

Not built yet: models from earlier cells, which come with #374.

## What is stored

Built so far: `experiment.json`, `plan.json` and `.gitignore`.

```
experiments/<id>/
  experiment.json  plan.json  summary.json  .gitignore
  cells/<station-version>/<task>/<arm>/rep-<n>/
    cell.json  checks.json  acceptance.json  reference.json  judge.json
    transcript.jsonl  diff.patch          (ignored by git)
```

Plan writes `plan.json` and a `.gitignore` that keeps `transcript.jsonl` and `diff.patch` out of git ([validated by writes plan.json and a .gitignore that keeps transcripts and diffs out of git, without touching experiment.json](../packages/pipeline/src/experiment.test.ts#L68)).

`cell.json` holds the fingerprint (station version, prompt sha256, model, CLI version, start sha), the outcome, the produces found, the cost, the tokens, `wall_ms` and the turns ([validated by runs one cell on an isolated pinned checkout, caches setup per task, writes cell.json and transcript.jsonl, and leaves the subject repository and agent file untouched](../packages/studio/src/backend/experiment-run-cell.acceptance.test.ts#L139)). The outcome and the tokens are read from Claude, Codex and Gemini transcripts alike, and the input tokens count what was read from the cache ([validated by is done with the outcome, counts the cached input and leaves out the unstated cost for a $vendor transcript](../packages/studio/src/backend/experiments/cell-result.test.ts#L52)). The station version changes with the station's prompt, settings, extra, needs, produces or outcomes, and with nothing else ([validated by changes station_version when the station prompt, setting, extra, needs, produces, or outcomes change, and keeps it when another node changes](../packages/studio/src/backend/experiment-run-cell.acceptance.test.ts#L299)). A cell that died from a login or a rate limit is `error` with a reason, and never counts as failed ([validated by records state error with reason and no outcome when the agent exits non-zero, reports is_error: true, or states no outcome](../packages/studio/src/backend/experiment-run-cell.acceptance.test.ts#L246)). Not built yet: it will be rerun only when asked.

The collection reader and `floor-pipeline lint` skip `experiments/` ([validated by skips experiments/ when linting and reading a collection, including markdown, YAML, and assembly-line.yaml inside it](../packages/pipeline/src/collection/lint-directory.acceptance.test.ts#L9)).

## Running on this machine

Built: one cell, run from the Plan tab ([validated by runs a cell from the Plan tab, shows running then done: success with Run disabled, opens the transcript on row click, and restores state on reload](../packages/studio/web/src/app/App.experiment-run-cell.acceptance.test.tsx#L77)), and its refusals ([validated by refuses duplicate runs, unknown cells, escaping needs, non-git subject repos, instruction files above cells, and failing setup](../packages/studio/src/backend/experiment-run-cell.acceptance.test.ts#L279)). Not built yet: running all cells, waves and the budget cap.

1. Each cell gets its own local clone at `start_sha`, outside the pack. The clone keeps only the start commit and the task branch ([validated by fetches the start commit alone onto task/<task> with no remote, then runs setup in it](../packages/studio/src/backend/experiments/cell-checkout.test.ts#L46)). What an interrupted run left in the cell's folder is removed first ([validated by leaves nothing of an interrupted run: not the file in the checkout, the run folder or the codex home](../packages/studio/src/backend/experiments/cell-checkout.test.ts#L132)).
2. The start is refused when a `CLAUDE.md`, `AGENTS.md` or `GEMINI.md` sits in any folder above the checkout ([validated by refuses $file in $where, naming it, and makes no checkout](../packages/studio/src/backend/experiment-run-cell-request.test.ts#L216)).
3. Studio runs the station through `previewOf` and `startAgentRun`, with the arm's model and effort as overrides on the run (**built**). `run.preview` and `run.start` take `model` and `effort` ([validated by sends model and effort on run.preview and run.start when filled in the Run tab](../packages/studio/web/src/app/RunPanel.acceptance.test.tsx#L72)). The Run tab offers a Model field with the agent's model as placeholder and an Effort select of `Default`, `low`, `medium` and `high` ([validated by shows an empty Model field with the agent model as placeholder and Effort options defaulting to Default](../packages/studio/web/src/app/RunPanel.acceptance.test.tsx#L41)). `.floor-studio/runs/<run>.json` records the `model` and `effort` that ran, and the agent file is not changed ([validated by writes model and effort to runs/<run>.json without modifying the agent file](../packages/studio/src/backend/run-requests.acceptance.test.ts#L123)). Codex gets a home of its own that holds only the person's login ([validated by gives codex a home with the login of $from and none of the person's instructions](../packages/studio/src/backend/experiment-run-cell-request.test.ts#L348)).
4. Cells run breadth-first, at most `parallel` at once, with a lane per vendor ([validated by runs replicate 1 before replicate 2, schedules by vendor up to parallel, caps budget, counts uncosted cells, and estimates cost](../packages/studio/src/backend/experiment-run.acceptance.test.ts#L194)).
5. Cancel stops the running cells ([validated by cancels running agents without writing cell.json, refuses invalid start/cancel states, and resumes after studio restart](../packages/studio/src/backend/experiment-run-recovery.acceptance.test.ts#L165)). The budget cap stops new ones ([validated by the same run test](../packages/studio/src/backend/experiment-run.acceptance.test.ts#L194)).
6. A restart resumes: a cell that has `cell.json` is skipped ([validated by the same recovery test](../packages/studio/src/backend/experiment-run-recovery.acceptance.test.ts#L165)). `rerun_errors` runs only the errors, and a failing setup refuses the start ([validated by reruns only errors with rerun_errors, isolates new station versions, and refuses failing setup before any agent runs](../packages/studio/src/backend/experiment-run-recovery.acceptance.test.ts#L200)).

After a cell ends, Studio scores it:

- **Checks** run on the final tree.
- **Acceptance** files run on the start tree and on the final tree; red then green is a pass. Built: see [Experiment file](#the-experiment-file).
- **The diff** is compared with `reference_sha`. Built: each done cell keeps `diff.patch` ([validated by writes diff.patch from start_sha covering committed, edited, and untracked files while excluding ignored files and keeping checkout index unchanged](../packages/studio/src/backend/experiment-scoring.acceptance.test.ts#L119)) and, for a task with a `reference_sha`, `reference.json` ([validated by writes reference.json with sorted files, jaccard_files (1/3, 1, 0), binary line counts, renames, and never fetches reference_sha into checkout](../packages/studio/src/backend/experiment-scoring.acceptance.test.ts#L183)); Plan refuses a `reference_sha` the repository lacks or an `expected_outcome` the station does not report ([validated by refuses experiment.plan when reference_sha is missing from repo or expected_outcome is not in station outcomes](../packages/studio/src/backend/experiment-scoring.acceptance.test.ts#L318)); a cell records `outcome_matches` against the task's `expected_outcome` ([validated by sets outcome_matches on done cells with expected_outcome and omits it on error cells and tasks without expected_outcome](../packages/studio/src/backend/experiment-scoring.acceptance.test.ts#L270)). The Results table shows Outcome and Files, and a cell opened on Plan shows its Diff ([validated by opens a Diff section with the patch text when clicking a finished cell on Plan, and shows Outcome and Files columns on Results](../packages/studio/web/src/app/App.experiment-scoring.acceptance.test.tsx#L73)). A cell that cannot be scored, as when the agent broke its checkout, keeps its result and says why in `score_error` ([validated by keeps the success of an agent that removed the checkout's .git, with score_error in cell.json](../packages/studio/src/backend/experiment-scoring-failure.test.ts#L15)).
- **The judge** runs as a single-station run of its own, and its cost is listed apart.

## Running on a cluster

**Not built yet.**

"Runs on" offers each cluster whose `cluster:<id>` tag claimed work on a known floor in the last 10 s. The floors are listed in `$XDG_CONFIG_HOME/floor-studio/floors.json`, as `{ name, url, token_env }`. With a cluster chosen, the model list follows that cluster's model catalog.

The floor needs no change:

- For each arm, Studio applies a one-node line and a copy of the agent with the arm's model, named `<agent>--<model>`, through the narrowed overlay `startFloorRun` uses.
- The copy is tagged `cluster:<id>`, so only that cluster claims it.
- The git start item carries `sha`, which the floor turns into the need's `ref`, and the pod checks it out.
- Cost, time and turns come back through `llm_call` and the visit.
- The pod pushes to `experiments/<id>/<cell>`. Studio fetches that branch, scores it locally and then deletes it.

The repository must be a remote the cluster can clone. A normal remote also holds the reference commits, so the agent could find the answer there. An experiment remote that holds only the start commits avoids that.

## The report

Built: the Version dropdown and the progress grid with Start, Cancel, Resume, Run on current version and Rerun errors ([validated by runs all cells from Start, turns into Cancel, survives reload while running, resumes, reruns errors, opens transcript, and switches to Run on current version](../packages/studio/web/src/app/App.experiment-run.acceptance.test.tsx#L156)). The rest is not built yet.

- **Ranking**: rank, success rate, judge mean, mean cost, mean time, and cost per working result (total cost divided by the cells that worked). A model with no price shows `unpriced`.
- **Charts**: quality against cost, the score by part, the time spread across replicates, and the results per task. They are inline SVG, ported from loop-bench's `plot.js`.
- **Version**: the Results tab has a Version dropdown and a line that says when the results are for an older station version ([validated by shows No results yet when empty, tracks current vs older status line, switches versions in the URL, and restores on reload](../packages/studio/web/src/app/App.experiment-results.acceptance.test.tsx#L157)). It still shows them when the line left the pack ([validated by shows old results when the experiment's line left the pack](../packages/studio/web/src/app/App.experiment-results.acceptance.test.tsx#L221)). "Run on current version" comes with #376.
- **PDF**: Export PDF prints the report through a print stylesheet, so nothing with a native binding is added.

A station with experiments shows "Experiments · n" in its header. The menu lists each experiment with its best arm and a "current" or "older version" chip. A station with none shows "New experiment".
