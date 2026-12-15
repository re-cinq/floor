---
title: Compare models on a station
description: Run an experiment in Studio across two models and two replicates, read the ranking and charts, export the PDF, and move it to a cluster.
wordBudget: 500
sidebar:
  order: 9
---

Here you will compare two models on the `write` station of [`review-loop`](/floor/cookbook/review-loop/) in `examples/cookbook`, across one task and 2 replicates. You need Node 22, `git`, and at least one of `claude`, `codex`, or `gemini`, logged in.

## 1. Open the pack and pin a subject repository

Clone `floor`, create a local git repository pinned to one commit, print its SHA, and open `examples/cookbook` in Studio:

```sh
git clone https://github.com/re-cinq/floor
git init ~/sample-subject && git -C ~/sample-subject commit --allow-empty -m "base"
git -C ~/sample-subject rev-parse HEAD
npx @re-cinq/floor-studio floor/examples/cookbook
```

## 2. Create the experiment

Pick `review-loop` in the sidebar, select the `write` node on the graph, and press **New experiment** in the Station panel. Enter `draft-models` for **Experiment id** and press **Create**.

Studio writes `experiments/draft-models/experiment.json` (and `.gitignore`) and opens **Edit** with **Line** set to `review-loop`, **Station** set to `write` (human stations like `review` are disabled), and **Runs on** set to **This machine**. A new experiment seeds empty `subject.repo` and `judge.model`, so **Save** refuses until `experiment.json` is filled in.

## 3. Add the subject, task, and models

Edit `floor/examples/cookbook/experiments/draft-models/experiment.json`. Point `subject.repo` at `~/sample-subject`, add one task at `<start-sha>` with the `topic` need `write` requires, list two `arms` and a `judge` model your CLI can run (or omit `judge` to rank on success rate alone), set `replicates` to `2`, and raise `budget_usd` above `0`:

```json title="experiments/draft-models/experiment.json"
{
  "id": "draft-models",
  "line": "review-loop",
  "station": "write",
  "runs_on": "local",
  "subject": {
    "repo": "~/sample-subject",
    "checks": []
  },
  "tasks": [
    {
      "id": "retry-notes",
      "start_sha": "<start-sha>",
      "needs": {
        "topic": { "value": "Release notes for automatic retries on HTTP 502 errors" }
      },
      "expected_outcome": "success"
    }
  ],
  "arms": [
    { "model": "claude-sonnet-5-5" },
    { "model": "claude-haiku-4-5" }
  ],
  "replicates": 2,
  "parallel": 2,
  "budget_usd": 5,
  "judge": { "model": "claude-sonnet-5-5" }
}
```

Reload Studio so **Edit** reads `experiment.json` (`1 task × 2 models × 2 replicates = 4 cells`). You can then tick **Models** or **Add a model** on **Edit** and press **Save** without overwriting the other fields in `experiment.json`.

## 4. Run the experiment

Open **Plan**. It shows `4 cells` (1 task × 2 models × 2 replicates) and the cost cap. Leave the permission on `acceptEdits` and press **Start**.

Studio clones `~/sample-subject` at `<start-sha>` outside the collection per cell and runs replicate 1 across both models before replicate 2. Click a finished cell (`done: success`) for its diff and transcript; **Rerun errors** retries any `error` cells.

## 5. Read the report and export the PDF

Open **Results**. **Ranking** orders the models by weighted score (quality `6`, cost `2`, time `2` by default), with cells, worked share, judge mean, median cost and time (`p25–p75` below), and cost per working result. Five charts follow — **Quality against cost**, **Quality against time**, **Score by part**, **Spread across replicates**, and **Results per task** — above the cells table (click a task id for judge grades and rationale).

Press **Export PDF** beside **Version** to print the report with experiment metadata, weights, model and CLI fingerprints, and 12-character commit SHAs. Every field and score file is in [Experiments](/floor/reference/experiments/).

## Run it on a cluster

List your floor in `$XDG_CONFIG_HOME/floor-studio/floors.json` (`[{ "name", "url", "token_env" }]`), export `AGENT_IMAGE` for `draft-writer`, pick `<floor> / <cluster>` under **Runs on** on **Edit**, and set `subject.repo` to a cloneable `https://`, `ssh://`, or `git@` URL. Each pod checks out `start_sha` and pushes to `experiments/<id>/<version>/<task>/<arm>/rep-<n>`; Studio fetches that branch locally, scores it, and deletes it from the remote. Because pods can read every commit on the remote they clone, push only `start_sha` commits to a dedicated experiment remote so reference commits and acceptance tests stay off the remote.
