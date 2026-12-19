---
title: Experiments
description: The experiment.json file, the folder layout under experiments/<id>/, cell states, and the score files Studio writes.
wordBudget: 500
sidebar:
  order: 8
---

An experiment in [Studio](/floor/reference/studio/) runs one agent station across tasks, models, and replicates against a pinned git repository, scores each cell, and ranks the models by quality, cost, and time. For a walkthrough, see [Compare models on a station](/floor/tutorials/compare-models-on-a-station/); for the design and test links, see [`docs/experiments.md`](https://github.com/re-cinq/floor/blob/main/docs/experiments.md).

## The `experiment.json` file

Studio stores each experiment at `experiments/<id>/experiment.json` in the collection. `floor-pipeline lint` and the collection reader ignore `experiments/`.

```json title="experiments/draft-models/experiment.json"
{
  "id": "draft-models",
  "line": "review-loop",
  "station": "write",
  "runs_on": "local",
  "subject": {
    "repo": "~/src/sample-repo",
    "setup": "npm ci",
    "acceptance_command": "npx vitest run {files}",
    "checks": [{ "name": "test", "command": "npm test", "timeout_minutes": 15 }]
  },
  "tasks": [
    {
      "id": "t-93",
      "start_sha": "a1b2c3d4",
      "needs": { "topic": { "value": "Retries" }, "repo": { "git": "subject" } },
      "reference_sha": "e5f6a7b8",
      "acceptance": ["test/retries.test.ts"],
      "expected_outcome": "success"
    }
  ],
  "arms": [{ "model": "claude-sonnet-5-5" }, { "model": "gpt-6", "effort": "high" }],
  "replicates": 2,
  "parallel": 2,
  "budget_usd": 25,
  "judge": { "model": "claude-opus-5-5" },
  "ranking": { "weights": { "quality": 6, "cost": 2, "time": 2 }, "quality": { "success": 0.7, "judge": 0.3 } }
}
```

Unknown keys are refused on every structured object in `experiment.json` (except inside `tasks[].needs.<name>`). Creating an experiment in Studio seeds `runs_on: "local"`, `replicates: 1`, `parallel: 1`, and `budget_usd: 0` (set `budget_usd` above `0` before pressing **Start**).

| Field | Default | Meaning |
| --- | --- | --- |
| `id` | required | Experiment id; matches `experiments/<id>/`. |
| `line` | required | Line id in the collection. |
| `station` | required | Node id of an agent or service station on `line` (never `human`). |
| `runs_on` | required (`"local"` in Studio) | `"local"` for local CLIs, or `{ "floor", "cluster" }` for a cluster listed via `$XDG_CONFIG_HOME/floor-studio/floors.json` (`[{ "name", "url", "token_env" }]`); see [Run an experiment on a cluster](/floor/tutorials/run-an-experiment-on-a-cluster/). |
| `subject.repo` | required | Local git path (`~` expands) when `runs_on` is `"local"`, or a cloneable `https://`, `ssh://`, or `git@` URL on a cluster. |
| `subject.setup` | none | Shell command run once per task and `start_sha` in a prepared checkout, and again on the copy before `checks`. |
| `subject.acceptance_command` | none | Shell command with `{files}` (shell-quoted per file) to run task `acceptance` files (15-minute limit). Required when a task sets `acceptance`. |
| `subject.checks` | `[]` | `{ "name", "command", "timeout_minutes"? }[]` run in order on a copy of each `done` cell's checkout (`timeout_minutes` defaults to `15`). |
| `tasks` | required | `{ "id", "start_sha", "needs", "reference_sha"?, "acceptance"?, "expected_outcome"? }[]`. `id` is unique; `start_sha` is the start commit; `needs` supplies every required station need as `{ "value" }`, `{ "file" }` (inside `experiments/<id>/`), or `{ "git": "subject" }`. Optional `reference_sha` names the known-good commit (never fetched into the cell checkout), `acceptance` lists files from `reference_sha`, and `expected_outcome` names the outcome a working cell must report. |
| `arms` | required | `{ "model", "effort"? }[]` (at least one, no duplicates). Optional `effort` is `"low"`, `"medium"`, or `"high"` (not used by `gemini`); the arm's key in paths and tables is `<model>` or `<model>-<effort>`. |
| `replicates` | required (`1` in Studio) | Runs per task and arm (`>= 1`). |
| `parallel` | required (`1` in Studio) | Maximum cells running at once across vendor lanes. |
| `budget_usd` | required (`0` in Studio) | Spend cap in USD (including judge cost); Studio starts no new cells once `spent_usd >= budget_usd`. |
| `judge` | none | Optional `{ "model", "effort"? }`. Grades each `done` cell `1`–`5` in an empty folder without seeing the arm's model (10-minute limit, one retry on bad JSON). When omitted, quality uses success rate alone. |
| `ranking` | `{ "weights": { "quality": 6, "cost": 2, "time": 2 }, "quality": { "success": 0.7, "judge": 0.3 } }` | Relative weights for the score and shares combining success rate with normalized judge mean (no negative values; neither group all `0`). |

## Folder layout

```text
experiments/<id>/
  experiment.json
  plan.json
  summary.json
  .gitignore
  baseline/<task>.json
  cells/<station-version>/<task>/<arm>/rep-<n>/
    cell.json
    checks.json
    acceptance.json
    reference.json
    judge.json
    transcript.jsonl    ignored by git
    diff.patch          ignored by git
```

Studio writes `.gitignore` with `transcript.jsonl` and `diff.patch`, leaving bulky transcripts and patches untracked while `experiment.json`, `plan.json`, `summary.json`, `baseline/<task>.json` (cached start-commit acceptance results), and every JSON score file can be committed with the collection. `<station-version>` hashes the agent file, its `.extra.md`, and the station's node (needs, produces, outcomes), keeping station edits apart from earlier runs. Working checkouts live outside the collection under `${XDG_CACHE_HOME:-~/.cache}/floor-studio/cells/`.

## Cell states and score files

Each finished cell writes `cell.json` last and atomically, with a `state` and optional error fields:

- `done`: the agent exited `0` without reporting failure and stated a valid station `outcome`. Counts toward working share, quality, cost, and time.
- `error`: the agent exited non-zero, timed out, failed to start, stated no outcome, or (on a cluster) pushed no branch; `reason` gives the cause. Counted separately, skipped by scorers, and rerun by **Rerun errors**.
- `score_error`: set on a `done` `cell.json` when reference scoring failed (for example, a broken `.git`, a failed cluster fetch, or a pushed branch not starting at `start_sha`). The cell stays `done`.
- `cleanup_error`: set on a `done` cluster `cell.json` when scoring succeeded but the remote refused to delete `experiments/<id>/<version>/<task>/<arm>/rep-<n>`. Scores stay intact and Results notes the leftover branch.

A CLI that reports tokens but no cost, such as Codex, is priced from the `prices` of the station's agent file for the cell's model, and the cell says `cost_source: "prices"`; a model with no price there stays unpriced, and a cost the CLI reported is never replaced.

| File | Written when | What it holds |
| --- | --- | --- |
| `cell.json` | Every finished cell | `state` (`"done"` or `"error"`), `outcome` or `reason`, `outcome_matches`, `produced` (`{ name, found }[]`), `permission`, `fingerprint` (`station_version`, `prompt_sha256`, `model`, `effort?`, `cli_version`, `start_sha`), `exit_code`, `cost_usd`, `cost_source` (`"prices"` when the cost was worked out from the agent file's `prices`), `tokens` (`{ input, output }`, cached input included), `turns`, `wall_ms`, `started_at`, cluster `runs_on` (`{ floor, cluster, run, visit }`), inline `reference`, `score_error`, and `cleanup_error`. |
| `checks.json` | Cell is `done` and `subject.checks` is non-empty | Optional `setup` (`{ passed, tail, wall_ms }`) and `checks` (`{ name, passed, timed_out, exit_code, tail, wall_ms }[]`, last 4000 chars of output), or `{ error }`. |
| `acceptance.json` | Cell is `done` and the task lists `acceptance` | `{ red_on_base, green_after, passed, tail, timed_out }`; `passed` requires `red_on_base` and `green_after`. |
| `reference.json` | Cell is `done` and the task sets `reference_sha` | `{ files, additions, deletions, reference_files, jaccard_files }`, or `{ error }`. |
| `judge.json` | Cell is `done` and `judge` is set | `{ model, correctness, completeness, closeness?, rationale, cost_usd? }` (`1`–`5`, `closeness` only with `reference_sha`), or `{ model, error, cost_usd? }`. |
| `summary.json` | Current version's cells finish or are scored | `{ version, weights, judge_cost_usd, arms }` with each arm's `rank`, `score`, `quality`, `success_rate`, `judge_mean`, `cost_usd` and `wall_ms` spreads (`{ p25, median, p75 }`), `cost_per_working_usd`, `working`, `errors`, and `few` (`< 2` done cells). |
