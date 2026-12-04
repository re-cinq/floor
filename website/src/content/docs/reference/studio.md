---
title: The floor-studio command
description: A local page that draws a collection's assembly lines, runs one agent station on your machine, and tests a whole line locally.
wordBudget: 415
sidebar:
  order: 4
---

`floor-studio` opens a page for a collection folder. It draws every assembly line, explains each station (events, needs, prompt placeholders), lets you edit prompts and agent settings, and runs one agent station with your own `claude` or `codex`. No floor or cluster is involved.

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

The Run tab takes a value for each need, a working folder and a permission (`acceptEdits` or `bypass`, as in the pod). Preview shows the exact prompt, command and any blocker. The transcript streams live and ends with the outcome, produces and lit edge.

Runs and typed needs live in the collection's `.floor-studio/`, which git ignores.

## Testing a whole line

Start, on New run under Runs, tests the line as saved: its screen shows the bag with your last values, a workspace folder and the permission. It copies the definitions into `<workspace>/<line>-<UTC time>/` and runs agents with your `claude`.

A station Studio cannot run waits for you in the Inspector: pick an outcome, fill its fields, press Report (Send for answering events). A field's [description](/floor/concepts/station/#describing-what-a-person-fills-in) is help text, an `enum` is a dropdown, and outcome descriptions show under their choice:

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

Under the graph, the run screen lists visits with outcome and cost, marks the current one, and shows the growing bag, web addresses as links. A row or node opens the Inspector: what went in (needs, prompt, transcript) beside what came out (outcome, produces, next visit), following the run to the next waiting visit. Cancel stops it. Runs opens past runs; the sidebar counts running ones.

An ended run's Inspector offers a permission and Run again from here: a new run from that visit, earlier visits copied, definitions as saved now. Edit the answer or Edit inputs replays with your changes.

A `kind: service` station adds a Test floor panel: the `export` lines for your worker, and the `station:<name>` tag it claims. Its visit rows show a worker's claim or give-up. Its Event JSON tab shows the body your worker posts, matching Fields and checked as you type, to send or copy as curl.
