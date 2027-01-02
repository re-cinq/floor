# Specs and their models

This folder holds Floor's specs and a model of each one. A spec is prose, in `specs/<name>/spec.md`. Its model, in `specs/<name>/spec.maude`, says the same in [Maude](https://maude.cs.illinois.edu/), and [spec-proof](https://github.com/re-cinq/spec-proof) walks every state the model can reach and reports where a spec contradicts itself or another spec.

## What is here

- `vocabulary/` holds the words every spec shares, and `subjects.json`, the register that spells each route once. Its files are listed under "The vocabulary" below.
- `runs/` says how an assembly run starts, walks its line, opens its visits, settles and is reopened, and what the route that cancels a run answers. The other specs build on it. `promises.maude` holds what is true of a run whoever moves it, with no rule beside it, and is the module `RUNS-PROMISES` a repository that walks runs by its own rules includes. The rest of the model is split by the sections of the spec: `walking.maude` with `walking.statements.maude` and `walking.words.maude`, then `visits.maude`, `settling.maude`, `starting.maude` and `reopening.maude`, and `spec.maude` is the module `RUNS` that includes them all. `spec.worlds.maude` holds the module `RUNS-WORLDS` with the start `floor`, the walk of the sample line by one run, which the check of a spec that builds on runs includes and does not write again.
- `starting/` says what a start checks and what it gives a run: its repo, its entry and the version of its line.
- `routing/` says which events each happening carries, how a start from outside and an event that answers for a person move a run, what a stop leaves in the queue and who may claim an abort.
- `station-contract/` says what a station declares, what a report carries, how the bag fills a need and what is frozen when a visit opens.
- `dispatch/` says how work is queued by tags, claimed, acked and given up, and how an agent visit's outcome is read.
- `events/` says who may post which event, how redelivery and dead-lettering work, and how long a run's events are kept.
- `presence/` says when a cluster is live and what holds when two things happen at once.
- `security/` says what each kind of caller is answered: the service token, a visit token, a gateway token and nobody.
- `costs/` says how a visit's cost is collected and what the run journal records.
- `schedules/` says what a schedule is, what a tick posts and how a run remembers the schedule that started it.
- `assembly-lines/` says how a line is stored in versions, what a repository's own version is, what archiving does and what the check of a line refuses.
- `definitions/` says how a station and an agent definition are versioned and written, what a visit records of them when it opens, and what deleting one does.
- `fan-out/` says how a node runs once for each entry of a list, how its branches fold into one and what a line with a fan-out must satisfy.
- `human-steps/` says how the visit of a human station waits, how a person or an event that answers for one completes it, and what a start by hand does to it.
- `agent-pods/` says what the brief of an agent visit holds, how the pod's ending becomes the report, when the fallback model restarts it and which conversation it resumes.
- `sweep/` says what deadline a visit gets, what the floor does with a visit past it and with an agent that ended without a report, what the hourly pass reaps and which replica runs the loop.
- `placeholders/` says which placeholders a start template and a prompt may hold, what each is replaced with and what is refused, and that a required need named `previous_error` or `previous_failures` refuses its visit. That last part, `floor-needs.maude`, includes runs alone, so another spec can build on it.
- `distribution/` says how a cluster is created and removed, what its own token reaches, what pausing does, and how an agent definition reaches a cluster as a recipe.
- `secrets/` says which repository secrets a visit receives, how a key is set and removed, how a value is sealed for a cluster and what the listing shows.
- `blobs/` says how a blob is stored and read, what an item of the bag carries and how a start seeds the bag.
- `live/` says what a viewer of a run's live feed receives, how it replays, what closes it and what the list of runs sends.
- `health/` says what the health, version and metrics routes answer, what a replica does when it starts and what the metrics count.
- `line-check/` says what the check of a line requires of the needs of a node, which shapes of a line it accepts though the walk cannot run them, and what a person may rely on once the check has accepted a line. It builds on the parts `branches.maude` and `join.maude` of `fan-out/` and on the part `floor-needs.maude` of `placeholders/`. What the check requires of needs is stated here and not in `assembly-lines/`.
- `run-reads/` says which filters the list of runs requires and takes, how it pages, and what the routes of one run and of the visits of a run answer.
- `records/` says what the route that writes the records of a visit takes and refuses, and what the route that reads them answers.
- `errors/` says what a refusal carries and what the floor answers for an id that cannot be one.
- `migrations/` says how the floor remembers a pipeline file that ran, what the three routes of migrations answer and who they answer.
- `local-floor/` says what an embedded floor listens on and lacks, how the state file of a floor with no database is written and read, and how the local agents run a visit on the same machine.
- `principles/` states the rules that hold for the whole engine and that no other spec states: that only a worker's claim leads to an `Agent` resource, that the floor calls no worker, and what a run keeps and what is worked out from its visits. It builds on the parts `queue.maude`, `claiming.maude` and `workers.maude` of `dispatch/`, and the overview in `.specify/spec.md` repeats its rules in short.
- `open-findings.txt` lists the findings the checks report. Each one pairs a statement of what Floor is meant to do with a short story in which the code does otherwise, so each waits for a fix of the code or a decision that the statement is wrong.
- `all.maude` and `exports.maude` are generated by `npm run specs:index`. Nobody edits them.

## The vocabulary

A vocabulary file names things and states nothing. `vocabulary/all.maude` loads them all, and a check file loads that one file.

- `floor.maude` holds the module `FLOOR-WORDS`: lines, runs with their state and outcome, subjects, stations and their kind (`StationKind`, `kindOf`), visits (`stationRun`, and `branchRun` for a branch of a fan-out), how a visit stands, the fact `openedByHand` for a visit a start by hand opened, and the helpers `working`, `settledAs`, `openOn`, `standsAt`, `stationOf` and `runOf`.
- `starting.maude` holds `FLOOR-STARTING`: the repo of a run (`FloorRepo`, `runRepo`, `repoOfRun`, and the repo `FloorRepo.shop` that several specs walk), the version of its line (`LineVersion`, `runVersion`), and `openOnIn`, which says that an open run holds a subject in a repo.
- `bag.maude` holds `FLOOR-BAG`: the name of an item (`ItemName`), an item a run was started with (`startItem`), an item the report of a visit produced (`producedItem`), what a station needs and produces (`needsItem`, `producesItem`), `bagHas`, which says that the bag of a run holds a name, and the two names the floor fills itself, `ItemName.previousError` and `ItemName.previousFailures`.
- `events.maude` holds `FLOOR-EVENTS`: the dispatch of a visit and how it stands (`visitDispatch` with `DispatchStanding.queued`, `.claimed`, `.acked` and `.dead`), the abort of a visit (`visitAbort`), and the internal events about a run (`runEvent` with `RunEvent.started`, `RunEvent.reopened` and `settledEvent(Outcome)`).
- `records.maude` holds `FLOOR-RECORDS`: a record appended to a visit (`recordOf`) and its kind (`RecordType.log`, `.turn`, `.llmCall`, `.produced`, `.session` and `.fallback`).
- `definitions.maude` holds `FLOOR-DEFINITIONS`: an agent definition (`AgentDefinition`, `agentOf`), its latest version and a repository's variant of it (`definitionLatest`, `definitionVariant`), and the version a visit recorded (`visitDefinition`).
- `blobs.maude` holds `FLOOR-BLOBS`: the name of a blob (`BlobHash`), the fact that the store holds one (`blobStored`) and the kind of an item (`ItemKind.value`, `.file` and `.git`).
- `distribution.maude` holds `FLOOR-DISTRIBUTION`: a paused cluster (`clusterPaused`), a cluster's own token (`clusterToken`), the version of an agent definition a cluster holds (`clusterHolds`) and the event that tells a cluster of a new one (`definitionChange`).
- `presence.maude` holds `FLOOR-PRESENCE`: a cluster and when its agent was last seen.
- `schedules.maude` holds `FLOOR-SCHEDULES`: a schedule, and the schedule a run remembers it was started by.
- `journal.maude` holds `FLOOR-JOURNAL`: an entry of a run's journal under its number (`journalled`, with the sort `JournalEntry` whose entries a spec declares), and `journalHas`, which says that a journal holds an entry under a number.
- `access.maude` holds `FLOOR-ACCESS`: the kinds of caller (`Caller.service`, `.visit`, `.cluster`, `.gateway` and `.nobody`, read with `callerNamed`) and the ways a route answers one (`Access.open`, `.own`, `.forbidden`, `.unauthenticated` and `.socketClosed`, read with `accessNamed`). A spec states who a route answers under the one property `"access"`, so that the checks compare what two specs say of the same route. Its check loads `../security/callers.maude`, includes `SECURITY-CALLERS` and joins into `said` the half of security it speaks of: `securityOpenSaid` for the service token, a gateway token, nobody, the open routes and the sockets, `securityClusterSaid` for a cluster token, or `securityCallersSaid` for both. A spec that speaks of a visit token loads `../security/visit-tokens.maude` as well and joins `securityReachSaid` and `securityClosedSaid`. A route that two specs answer differently for one caller is then reported as a `CONFLICT`.
- `dispatch.maude` holds `FLOOR-DISPATCH`: the worker that holds a dispatch (`DispatchWorker`, `dispatchClaim`), the Agent resource made for a visit (`agentResource`), what the catalog of a cluster answers for a model (`catalogAnswer`, with `fallbackNamed`), and a station that requires a result (`resultRequired`).

A spec that tells apart a state the vocabulary lacks declares one more constructor of the vocabulary's sort in its own module, as a spec may add a way a dispatch stands to `DispatchStanding`. It never declares a sort, a fact or an operator under a name the vocabulary has.

## Building on runs

A spec that walks runs includes `RUNS` and reuses its rules, its facts and the operators below. It never writes a second walk, and it never opens or closes a visit by writing the `visit` fact itself, because the bag, the counts and the refusal of a node are kept by these operators.

### The load lines of a check file

A check file loads the kernel, the vocabulary, the parts of runs in this order, and then its own files.

```
load spec-proof.maude
load ../vocabulary/all.maude
load ../runs/promises.maude
load ../runs/walking.maude
load ../runs/walking.statements.maude
load ../runs/walking.words.maude
load ../runs/visits.maude
load ../runs/settling.maude
load ../runs/starting.maude
load ../runs/reopening.maude
load ../runs/spec.maude
```

The model then writes `including RUNS .`, and its check module joins `floorRunsSaid(SOUP)` into `said(SOUP)`. A check that needs the walk of the sample line as a start loads `../runs/spec.worlds.maude` after these and includes `RUNS-WORLDS`, which gives it the start `floor`.

### The effect operators

Each operator takes the whole soup and returns the soup after the action. A rule calls one on its right-hand side with everything its left-hand side matched, for example `{ reported(VISIT, VisitState.failed, visit(VISIT, VisitState.open) SOUP) }`.

- `reported(Visit, VisitState, Soup)` is what a report does (runs:W1). On an open visit of a run that has not settled it closes the visit, records what the visit produced, starts the unattended counts again when the station is of human kind, and takes the edge that leaves the node. On a visit that is not open, or on a run that has settled, it returns the soup unchanged.
- `visitOpens(Run, Station, Soup)` is what opening a node does (runs:W1). It calls `openRefused` when a required need of the station is not in the bag, it calls `visitsRanOut` when the run has made `visitLimit` visits with no person acting, and otherwise it records the visit at the node's next iteration through `visitOpened`.
- `visitOpened(Visit, Soup)` is what a recorded visit does (runs:W7). The visit of a marker reports `success` at once, and any other visit stands open.
- `visitWritten(Visit, Soup)` is what the store writes of a visit it records as open. A spec that says what a visit records when it opens, such as the version of its agent definition, changes this operator and leaves `visitOpened` to a spec that says what happens to the recorded visit.
- `visitCloses(Visit, VisitState, Soup)` closes an open visit as a report says and writes its `producedItem` facts, without moving the walk. A rule uses it when it closes a visit and then decides itself what follows.
- `edgeTakes(Run, Station, VisitState, Soup)` takes the edge that leaves the station on that outcome (runs:W2, runs:W5). It settles the run as `iteration_max` when a limit of the edge is spent, and otherwise counts the edge and calls `arrives`.
- `arrives(Run, EdgeEnd, Soup)` is what the walk does where an edge leads. At `toNode(Station)` it opens the node unless another visit of the run is open (runs:W6), at `EdgeEnd.exit` it settles the run as `success` (runs:E1), at `EdgeEnd.failNode` as `failed` (runs:E2), and at `EdgeEnd.none` as `error` (runs:E6).
- `runSettles(Run, Outcome, Soup)` writes the outcome on the run. Every settling goes through it, so a spec that says what a settling carries changes this one operator.
- `openRefused(Run, Station, Soup)` is what the store does with a node it refuses to open (runs:E3), and `visitsRanOut(Run, Soup)` is what it does with a run that made its last unattended visit (runs:E7). Both settle the run as `error`, and neither records a visit.
- `handOpens(Run, Station, Soup)` is what a start by hand does to a run that is open (runs:H3, runs:H4, runs:H5). It starts every count of the run again, marks the visit with `openedByHand` and opens the node through `visitOpens`, and it calls `openRefused` when a required need is missing. Closing visits before it, and setting a settled run open again, is the caller's part.

Each of these has an `[owise]` equation, so an equation a later spec writes for the same operator wins wherever it applies. A spec whose words say that it changes what runs says writes a conditional equation guarded by `not withdrawn("runs:<id>", SOUP)`, declares `eq amendedBy("runs:<id>") = "<spec>:<id>" .`, and writes an invariant for its own statement, as the convert-spec skill describes. An equation of a later spec cannot call the default it replaces, so it writes the whole new behaviour. A spec that only adds a fact to what an action leaves, such as a dispatch for an open visit, may instead write an equation on the state, as routing does.

### Describing a line

A line is described by equations on plain operators, and the spec that declares a line or a station writes them in its own module.

- `entryOf(Line)` is the node a run of the line begins at.
- `edgeOn(Line, Station, VisitState)` is where the edge with that outcome as its `on` leads, and `edgeAlways(Line, Station)` is where the edge whose `on` is `always` leads. An edge leads to `toNode(Station)`, `EdgeEnd.exit` or `EdgeEnd.failNode`, and a node with no equation has no such edge, which is `EdgeEnd.none`.
- `iterationMax(Line, Station, VisitState)` and `unattendedMax(Line, Station, VisitState)` are the limits of the edge that leaves the station on that outcome, and 0 means no limit.
- `kindOf(Station)` is the kind of the station, and `needsItem(Station, ItemName)` and `producesItem(Station, ItemName)` say what it requires and produces.
- A spec that declares a further `ItemName` writes one more conditional equation for `lacksNeed(Run, Station, Soup)` and, when a report produces the item, an equation for `visitCloses`, since both speak only of `ItemName.draft` today.
- `visitLimit` is 200, and a check module that walks a smaller world states its own, such as `eq visitLimit = 3 .`

The sample line `Line.sample` has `Station.first`, an agent's station that produces `ItemName.draft`, and `Station.second`, a service's station that needs it. The first station's success leads to the second and its failure leads back to itself with an `iteration_max` of 1. The second station's success leads to the exit, and anything else it reports leads to the fail node by an `always` edge. `Line.reviewed` exists for the examples only and no rule starts a run of it: it has `Station.first`, `Station.reviewer`, which is of human kind, and `Station.gate`, which is a marker. A spec that needs a person's station may give `Station.reviewer` edges on its own line.

### What a start soup in the middle of a walk must state

Runs keeps three kinds of bookkeeping that a walk from `idleRun` writes by itself. A start soup that begins later states them, or the walk goes on as if nothing had happened before.

- `producedItem(Visit, ItemName)` is needed for every item a later node requires. A soup with an open visit of `Station.second` holds `visit(stationRun(RUN, Station.first, 1), VisitState.succeeded)` and `producedItem(stationRun(RUN, Station.first, 1), ItemName.draft)`, or runs:E3 breaks at once.
- `edgeTaken(Run, Station, VisitState, total, sinceAPersonActed)` says how often a limited edge was taken. A soup with the second visit of `Station.first` open holds `edgeTaken(RUN, Station.first, VisitState.failed, 1, 1)`, or the edge back is taken once more than its `iteration_max` allows.
- `unattendedVisits(Run, count)` says how many visits the run made since a person last acted. A soup may leave it out, which counts as none, unless its check lowers `visitLimit`.

A visit that a start by hand opened is stated with `openedByHand(Visit)`, or two open visits of one run break runs:W6.

## Checking the models

`npm run specs:check` runs the lint, the links of every statement to its `spec.md`, and the check of every model, one folder per core. A finding of a check (`HOLE`, `BREAKS` or `CONFLICT`) does not fail the command by itself: the findings of all the checks must be exactly the ones `open-findings.txt` lists, so a new finding fails, and so does one that went away while its line stayed. A spec that builds on another finds that spec's findings too, so a finding is listed once for every check that finds it. A start that walks no state also fails the command, because it means Maude did not finish its search. It needs Maude 3.5.1: the binary that `MAUDE` points at, or `maude` on the path. CI runs the same command in the job `spec models`.

Every Markdown file under `specs/` needs a model, except a `README.md`, and the command fails on a new one that no model states or whose model no `check.maude` loads ([validated by `every-spec-modelled.test.mjs:15`](../scripts/every-spec-modelled.test.mjs#L15)). The setting `everySpecModelled` in `spec-proof.json` at the root says so, and a spec that has to stay without a model goes under `notModelled` there, with its reason ([every setting](https://re-cinq.github.io/spec-proof/reference/spec-proof-json/)).

After a model is added, moved or split, run `npm run specs:index` and commit the two generated files.

## Other repositories prove against these models

`exports.maude` loads the vocabulary and every spec, without the check files. A repository that depends on a Floor package names that package in its own `spec-proof.json` and runs `spec-proof init`, which fetches this folder at the tag of the version it has installed. Its models then include Floor's modules, such as `FLOOR-WORDS` and `RUNS`, and its checks search Floor's statements in its own worlds. A release tag therefore has to hold this folder.

The vocabulary carries only what Floor knows. A run is a line and where the run stands. The repository Floor records on a run is a fact of its own, `runRepo`, with Floor's own sort `FloorRepo`, so a product that imports these words keeps its own idea of a repository beside it.
