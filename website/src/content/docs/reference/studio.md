---
title: The floor-studio command
description: A local page that draws a collection's assembly lines, runs one agent station on your machine, and tests a whole line locally.
wordBudget: 415
sidebar:
  order: 4
---

`floor-studio` opens a page for a collection folder. It draws every assembly line, explains each station (its events, needs and prompt placeholders), lets you edit prompts and agent settings, and runs one agent station with your own `claude` or `codex`. No floor or cluster is involved.

A line folder may sit in a [group folder](/floor/specs/collection/#1-layout). The page follows `groups` in `floor-collection.yaml`, draws the lines the collection reads and lists every refused file with its reason.

## How do I open my collection in Studio?

From the collection folder, run:

```sh
npx @re-cinq/floor-studio .
```

The dot means the current directory. From another directory, replace it with the path to your collection folder.

Studio opens your collection in the browser. If the browser stays closed, open the full URL printed in the terminal. Keep the command running while you use Studio, then press Ctrl+C to stop it.

## Options

| option | meaning |
|---|---|
| `dir` | the collection. Default: the current directory |
| `--port <n>` | the backend's socket port on `127.0.0.1`. Default: a free one |
| `--host-key <name>` | a frontmatter key the host owns. Repeatable. The collection's `floor-collection.yaml` can name them instead |
| `--no-open` | print the url only. Otherwise the browser opens after 3 seconds, unless a page has already connected |

Exit codes: 0 on `--help`, 1 for a directory that does not exist, 2 for a bad argument.

## Running a station

The Run tab takes a value for each need, a working folder and a permission (`acceptEdits`, or `bypass` as in the pod). Preview shows the exact prompt and command and what blocks the run. A run's transcript streams live, survives a page reload, and ends with the outcome, the produces found and the edge lit on the graph.

Runs and typed needs are kept in `.floor-studio/` in the collection, which ignores itself in git.

## Testing a whole line

Test locally runs the line as saved on disk. The start screen shows the bag at start, with your last values, and a workspace folder. Browse opens the typed folder, else home; type to filter, Tab completes. Start copies the definitions into `<workspace>/<line>-<UTC time>/` (`-2` and on when taken) and runs agents with your `claude`; the floor's routing picks each step.

A station Studio cannot run waits under Waiting for you, below its `description`. An outcome whose next node reads what the station produces gets a box with its fields (a file pasted or picked); the other outcomes share a row, and an answering event gets a button. A field's [description](/floor/concepts/station/#describing-what-a-person-fills-in) is help text, an `enum` is a dropdown, and an outcome's description sits in its box or shows on hover:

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

The run screen lists each visit with its outcome and cost, shows the growing bag, and opens the run or visit folder. Cancel stops the run. The line lists its test runs, past ones too, with their bag; the sidebar counts running ones.
