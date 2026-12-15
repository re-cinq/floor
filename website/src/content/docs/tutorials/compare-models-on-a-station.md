---
title: Compare models on a station
description: Run an experiment in Studio across two models and two replicates, read the ranking and charts, export the PDF, and move it to a cluster.
wordBudget: 650
sidebar:
  order: 9
---

Here you will compare two Claude models on the `write` station of [`review-loop`](/floor/cookbook/review-loop/) in `examples/cookbook`, on one task with 2 replicates. You need Node 22, `git` and the `claude` CLI, logged in. The run takes about a minute and costs well under a dollar.

## 1. Open the pack and pin a subject repository

Clone `floor`, make a small git repository for the station to work in, print its commit, and open `examples/cookbook` in Studio:

```sh
git clone https://github.com/re-cinq/floor
git init ~/sample-subject && git -C ~/sample-subject commit --allow-empty -m "base"
git -C ~/sample-subject rev-parse HEAD
npx @re-cinq/floor-studio floor/examples/cookbook
```

## 2. Create the experiment

Pick `review-loop` in the sidebar and click the **Write** node. Press **New experiment** in the station panel, enter `draft-models` as the **Experiment id**, and press **Create**.

![The write station's panel with its New experiment button](../../../assets/experiments/new-experiment.png)

Studio writes `experiments/draft-models/experiment.json` and opens **Edit**, with **Line** `review-loop`, **Station** `write` and **Runs on** `This machine`.

## 3. Add the subject, the task and the models

Under **Models**, the agent's own model, `claude-sonnet-5-5`, is already ticked. Type `claude-haiku-5-5` into **Add a model**, press **Add**, and tick it.

In **Experiment JSON**, under the form, fill the subject, one task and the judge, using the commit you printed:

```json title="Experiment JSON (the parts to change)"
{
  "subject": { "repo": "~/sample-subject", "checks": [] },
  "tasks": [
    {
      "id": "retry-notes",
      "start_sha": "<start-sha>",
      "needs": { "topic": { "value": "Release notes for automatic retries on HTTP 502 errors" } },
      "expected_outcome": "success"
    }
  ],
  "replicates": 2,
  "parallel": 2,
  "budget_usd": 5,
  "judge": { "model": "claude-sonnet-5-5" }
}
```

The line under the models follows your edits: `1 task × 2 models × 2 replicates = 4 cells`. Press **Save**.

![Edit with two Claude models ticked](../../../assets/experiments/edit.png)

## 4. Run it

Open **Plan**, which lists the 4 cells, and press **Start**.

![Plan before the start: four cells waiting](../../../assets/experiments/plan.png)

Studio clones `~/sample-subject` at the task's commit for each cell, outside the pack, and runs replicate 1 of both models before replicate 2.

You can stop Studio at any time. When you open it again, finished cells keep their results and the button reads **Resume**: press it to run the rest.

![Plan after a restart: two cells done, two waiting, and Resume](../../../assets/experiments/resume.png)

When every cell is done, the button turns off and says `All cells are done`. Click a cell's `done: success` to see its diff, the `draft.md` it produced and its transcript. **Rerun errors** runs again any cell that ended in `error`.

![An opened cell with the draft.md it produced](../../../assets/experiments/cell.png)

## 5. Read the results

Open **Results**. **Ranking** orders the models by a weighted score (quality `6`, cost `2`, time `2` by default), with the share of cells that worked, the judge's mean grade, the median cost and time with their spread, and the cost per working result. Each part is scored against the other models, so here `claude-haiku-5-5`, graded a little higher, cheaper and quicker, scores 1 and `claude-sonnet-5-5` scores 0.

![The Ranking table](../../../assets/experiments/ranking.png)

Five charts follow: **Quality against cost**, **Quality against time**, **Score by part**, **Spread across replicates** and **Results per task**.

![The charts under the Ranking table](../../../assets/experiments/charts.png)

To try a Codex model, tick it under **Models** too. Codex states no cost, so it reads `unpriced` until the agent file lists it under `prices`.

## 6. Export the PDF

Press **Export PDF** beside **Version** and save from the print dialog. The report opens with the line, the station, the version, the weights, the model and CLI versions and the task's commit, then the ranking and the charts.

![The first page of the PDF report](../../../assets/experiments/report.png)

## 7. Find it again

The `write` station's panel now has an **Experiments · 1** button. It lists the station's experiments, newest first, with the date, the best model, and whether each ran on the station as it is now (`current`) or on an older version.

![The Experiments menu on the write station](../../../assets/experiments/station-menu.png)

Every field and score file is described in [Experiments](/floor/reference/experiments/).

## Run it on a cluster

List your floor in `$XDG_CONFIG_HOME/floor-studio/floors.json` (`[{ "name", "url", "token_env" }]`), export `AGENT_IMAGE` for `draft-writer`, pick `<floor> / <cluster>` under **Runs on** on **Edit**, and set `subject.repo` to a cloneable `https://`, `ssh://`, or `git@` URL. Each pod checks out `start_sha` and pushes to `experiments/<id>/<version>/<task>/<arm>/rep-<n>`; Studio fetches that branch locally, scores it, and deletes it from the remote. Because pods can read every commit on the remote they clone, push only `start_sha` commits to a dedicated experiment remote so reference commits and acceptance tests stay off the remote.
