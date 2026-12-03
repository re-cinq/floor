---
title: The floor-studio command
description: A local page that draws a collection's assembly lines, runs one agent station on your machine, and tests a whole line locally.
wordBudget: 415
sidebar:
  order: 4
---

`floor-studio` opens a page for a collection folder. It draws every assembly line, explains each station (events, needs, prompt placeholders), lets you edit prompts and agent settings, and runs one agent station with your own `claude` or `codex`. No floor or cluster is involved.

A line folder may sit in a [group folder](/floor/specs/collection/#1-layout). The page follows `groups` in `floor-collection.yaml`, draws the lines it reads and lists each refused file with its reason.

## How do I open my collection in Studio?

From the collection folder, run:

```sh
npx @re-cinq/floor-studio .
```

From elsewhere, give its path instead of the dot.

Studio opens in the browser; if not, open the URL printed in the terminal. Keep the command running; Ctrl+C stops it.

## Options

| option | meaning |
|---|---|
| `dir` | the collection. Default: the current directory |
| `--port <n>` | the backend's socket port on `127.0.0.1`. Default: a free one |
| `--host-key <name>` | a frontmatter key the host owns. Repeatable. The collection's `floor-collection.yaml` can name them instead |
| `--no-open` | print the url only. Otherwise the browser opens after 3 seconds, unless a page has already connected |

Exit codes: 0 on `--help`, 1 for a missing directory, 2 for a bad argument.

## Running a station

The Run tab takes a value for each need, a working folder and a permission (`acceptEdits` or `bypass`, as in the pod). Preview shows the exact prompt and command and what blocks the run. The transcript streams live and ends with the outcome, the produces and the lit edge.

Runs and typed needs are kept in `.floor-studio/` in the collection; it ignores itself in git.

## Testing a whole line

Start, on New run under Runs, tests the line as saved on disk. Its start screen shows the bag at start with your last values, and a workspace folder. Start copies the definitions into `<workspace>/<line>-<UTC time>/` and runs agents with your `claude`; the floor's routing picks each step.

A station Studio cannot run waits under Waiting for you, below its `description`. An outcome whose next node reads the station's produces gets a box of fields; the other outcomes share a row, and answering events get buttons. A field's [description](/floor/concepts/station/#describing-what-a-person-fills-in) is help text, an `enum` is a dropdown, and an outcome's description shows in its box or on hover:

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

The run screen lists each visit with its outcome and cost, shows the growing bag, and opens the run or visit folder. Select a visit, by row or graph node, to open an Inspector: what went in (needs, prompt, transcript) beside what came out (outcome, produces, next visit). Cancel stops the run. Runs opens past runs; the sidebar counts running ones.

A line with a `kind: service` station also shows a Test floor panel: the `export` lines to start your worker with, and the `station:<name>` tag it claims. A service visit's row shows whether a worker claimed it or gave up; its buttons stay.
