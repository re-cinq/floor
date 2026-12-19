---
title: The floor-studio command
description: A local page that draws a collection's assembly lines, runs one agent station on your machine, and tests a whole line locally.
wordBudget: 440
sidebar:
  order: 4
---

`floor-studio` opens a page for a collection folder. It draws every assembly line, explains each station (events, needs, prompt placeholders), lets you edit prompts and agent settings, and runs one agent station with your own `claude`, `codex` or `gemini`. Only an [experiment on a cluster](/floor/tutorials/run-an-experiment-on-a-cluster/) needs a floor.

A line folder may sit in a [group folder](/floor/specs/collection/#1-layout). The page follows `groups` in `floor-collection.yaml`, draws what it reads and lists each refused file with its reason.

## How do I open my collection in Studio?

From the collection folder, run:

```sh
npx @re-cinq/floor-studio .
```

From elsewhere, give its path.

Studio opens in the browser, or at the printed URL. Ctrl+C stops it.

## Options

| option | meaning |
|---|---|
| `dir` | the collection. Default: the current directory |
| `--port <n>` | the backend's socket port on `127.0.0.1`. Default: a free one |
| `--host-key <name>` | a frontmatter key the host owns. Repeatable. The collection's `floor-collection.yaml` can name them instead |
| `--no-open` | print the url only. Otherwise the browser opens after 3 seconds, unless a page has already connected |

Exit codes: 0 on `--help`, 1 for a missing directory, 2 for a bad argument.

## Running a station

The Run tab takes each need, a folder, a permission (`acceptEdits` or `bypass`) and optional Model and Effort (`low`, `medium`, `high`) overrides; the agent file stays untouched. Preview shows the prompt, command and blockers. The transcript streams live and ends with outcome, produces and lit edge.

Runs and typed needs live in `.floor-studio/`, ignored by git.

To compare models across tasks and replicates on one station, see [Experiments](/floor/reference/experiments/) and [Compare models on a station](/floor/tutorials/compare-models-on-a-station/).

## Testing a whole line

Start, on New run under Runs, tests the line as saved: the bag with your last values, a workspace folder and the permission. It copies the definitions into `<workspace>/<line>-<UTC time>/` and runs agents with your `claude`, `codex` or `gemini`. `${NAME}` placeholders are filled from Studio's environment. See [Test a line with Studio](/floor/tutorials/test-a-line-with-studio/).

A station Studio cannot run waits for you in the Inspector: pick an outcome, fill its fields, press Report (Send for answering events). A field's [description](/floor/concepts/station/#describing-what-a-person-fills-in) is help text, an `enum` is a dropdown, a file is pasted or picked, and outcomes show their descriptions:

```yaml
reviewer:
  kind: human
  description: Reads the change and decides how deep the review goes.
  outcomes: [links_only, superseded]
  outcome_descriptions:
    links_only: Only the links changed; check they resolve.
    superseded: A newer change replaces this one.
  needs: []
  produces:
    - name: review_mode
      kind: value
      description: How much of the change the reviewer reads.
      enum: [links_only, whole_diff]
```

![A finished test run](../../../assets/studio/settled.png)

Under the graph, the run screen lists visits with outcome and cost, marks the current one, and shows the bag. A row or node opens the Inspector's tabs: what went in (needs, prompt, transcript) and what came out (outcome, error, produces, next), following to the next waiting visit. Cancel stops it. Runs lists past runs; the sidebar counts live ones.

An ended run's header sets the replays' permission; its Inspector offers Run again from here: a new run from that visit, earlier visits copied, definitions as saved. Edit the answer or Edit inputs replays with your changes.

Studio runs the real floor, embedded; the sidebar's floor server button shows how to connect your stations. Under the form, "As the worker sends it" is the body a worker posts, to send or copy.
