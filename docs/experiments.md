# Experiments

**Not built yet.** This page is the spec. Whoever builds a part removes the mark from its section.

An experiment answers one question: which model makes this station work best for the money? Studio runs one agent station alone, many times, against a repository pinned to one commit, with a different model each time. It scores every run and keeps the results as JSON beside the lines, then shows charts and a report that exports to PDF.

Screen previews, with sample data: https://claude.ai/artifact/RVHzve7z7tzHaovZNzuhJy

## Terms

- **Experiment**: one folder, `experiments/<id>/` in the pack, holding `experiment.json` and the results. A station can have any number of them, and none is ever overwritten ([validated by leaves the experiment.json of an id already used untouched](../packages/studio/src/backend/experiment-create-request.test.ts#L43)).
- **Task**: fixed inputs for the station. A task has a `start_sha`, the need values, and an optional `reference_sha`, `acceptance` test files and `expected_outcome`. Whatever an earlier station would produce is given as a fixture, so only this station runs.
- **Arm**: one model, with an optional effort.
- **Cell**: one task × one arm × one replicate, which is one single-station run ([validated by expands the file into one cell for each task, arm and replicate](../packages/pipeline/src/experiment.test.ts#L26)).
- **Station version**: a short hash of the agent file, its `.extra.md` and the station's node in the line (its needs, produces and outcomes). Cells are stored under it, so two versions are never ranked together.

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

`setup` installs dependencies once per task checkout, and every arm reuses the result. A `git` need set to `"subject"` is the cell's own checkout. The editor lists every problem and Plan refuses while there is one: a line or station not in the open collection (a line that left the pack is reported missing and the file keeps it), a human station, a task that gives a need the station does not declare or leaves out one it requires, a `start_sha` that is not a commit in the subject repo, fewer than one replicate, or a task id used twice ([validated by names each way the file disagrees with the open collection, and passes a file that agrees](../packages/pipeline/src/experiment.test.ts#L87)). The ranking defaults are loop-bench's.

The setup page fills Line and Station from the open collection. A human station is listed but disabled. The model list is built when the page opens, from four sources: the CLIs on the PATH, the pack's agent files and price lists, and earlier cells. A model no runner can reach is disabled.

## What is stored

```
experiments/<id>/
  experiment.json  plan.json  summary.json  .gitignore
  cells/<station-version>/<task>/<arm>/rep-<n>/
    cell.json  checks.json  acceptance.json  reference.json  judge.json
    transcript.jsonl  diff.patch          (ignored by git)
```

Plan writes `plan.json` and a `.gitignore` that keeps `transcript.jsonl` and `diff.patch` out of git ([validated by writes plan.json and a .gitignore that keeps transcripts and diffs out of git, without touching experiment.json](../packages/pipeline/src/experiment.test.ts#L58)).

`cell.json` holds the fingerprint (station version, prompt sha256, model, CLI version, start sha), the outcome, the produces found, the cost, the tokens, `wall_ms` and the turns. A cell that died from a login or a rate limit is `error` with a reason. It is never counted as failed, and it is rerun only when asked. The collection reader and `floor lint` skip `experiments/`.

## Running on this machine

1. Each cell gets its own local clone at `start_sha`, outside the pack. The clone keeps only the start commit and the task branch.
2. The start is refused when a `CLAUDE.md`, `AGENTS.md` or `GEMINI.md` sits above the cells folder.
3. Studio runs the station through `previewOf` and `startAgentRun`, with the arm's model as an override on the run. The agent file is not changed.
4. Cells run breadth-first, at most `parallel` at once, with a lane per vendor.
5. Cancel stops the running cells. The budget cap stops new ones.
6. A restart resumes: a cell that has `cell.json` is skipped.

After a cell ends, Studio scores it:

- **Checks** run on the final tree.
- **Acceptance** files run on the start tree and on the final tree; red then green is a pass.
- **The diff** is compared with `reference_sha`.
- **The judge** runs as a single-station run of its own, and its cost is listed apart.

## Running on a cluster

"Runs on" offers each cluster whose `cluster:<id>` tag claimed work on a known floor in the last 10 s. The floors are listed in `$XDG_CONFIG_HOME/floor-studio/floors.json`, as `{ name, url, token_env }`. With a cluster chosen, the model list follows that cluster's model catalog.

The floor needs no change:

- For each arm, Studio applies a one-node line and a copy of the agent with the arm's model, named `<agent>--<model>`, through the narrowed overlay `startFloorRun` uses.
- The copy is tagged `cluster:<id>`, so only that cluster claims it.
- The git start item carries `sha`, which the floor turns into the need's `ref`, and the pod checks it out.
- Cost, time and turns come back through `llm_call` and the visit.
- The pod pushes to `experiments/<id>/<cell>`. Studio fetches that branch, scores it locally and then deletes it.

The repository must be a remote the cluster can clone. A normal remote also holds the reference commits, so the agent could find the answer there. An experiment remote that holds only the start commits avoids that.

## The report

- **Ranking**: rank, success rate, judge mean, mean cost, mean time, and cost per working result (total cost divided by the cells that worked). A model with no price shows `unpriced`.
- **Charts**: quality against cost, the score by part, the time spread across replicates, and the results per task. They are inline SVG, ported from loop-bench's `plot.js`.
- **Version**: a banner says when the results are for an older station version, beside a Version dropdown and "Run on current version".
- **PDF**: Export PDF prints the report through a print stylesheet, so nothing with a native binding is added.

A station with experiments shows "Experiments · n" in its header. The menu lists each experiment with its best arm and a "current" or "older version" chip. A station with none shows "New experiment".
