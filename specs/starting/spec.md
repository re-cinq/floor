# Starting a run

A start is what begins an assembly run. This spec says through which doors a start comes, what is checked before anything is written, which repo and which version of the assembly line the run gets, and where on the line it begins. The join of a start with an open run on the same subject is in [runs](../runs/spec.md). The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, and [api_sketch](../../docs/api_sketch.md) describes the route.

## The two doors

- A run is started through the route `POST /assembly-lines/{id}/start` or by an event the assembly line declares as a start event, and both doors call the same start.
- The start route answers 201 when it begins a run, and 200 with `joined: true` when it returns the open run that holds the subject.
- An event starts only the latest version of an assembly line.

## The repo of a run

- A run has a repo when its assembly line has a `git` argument or when whoever starts it names one.
- A start that names no repo, on an assembly line with no `git` argument, begins a run with no repo.
- An assembly line that declares a `git` argument is refused a start without a repo through either door, and the start route answers 400.

## Internal events

- An assembly line never starts on an internal event of its own runs.
- An assembly line starts on an internal event of another assembly line's run, so two assembly lines can start each other in turn.

## The entry

- A start may name an entry, a node other than the assembly line's own entry, and the run then begins at that node.
- A start is refused when the entry it names does not exist or is a node that ends a run.
- A start that names the assembly line's own entry is always allowed.

## The check of the arguments

- A start is checked against the arguments its assembly line declares before anything is written and before the join on the subject, whichever door it came through.
- A start that lacks a declared argument, or holds one as another kind, is refused with one refusal that names every such argument, and the start route answers 400.
- A start item the assembly line does not declare is allowed and kept in the run's bag.

## The pinned version

- A start that names a `lineHash` runs that version of the assembly line, and a start that names none runs the latest.
- A start whose `lineHash` is not a version of the assembly line is refused, and the start route answers 400.
