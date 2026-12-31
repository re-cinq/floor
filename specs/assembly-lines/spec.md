# Assembly lines

An assembly line is a definition: it lists nodes, the edges between them, the arguments a run starts with and the events that start one, and it describes work and does none. This spec says how an assembly line is stored as versions named by their content, what a repository's own version of a line is and which version a start then runs, what archiving does, and which lines are refused when they are written. The version a start pins with a `lineHash` is in [starting](../starting/spec.md), and how a run walks its line is in [runs](../runs/spec.md). The design pages [api_sketch](../../docs/api_sketch.md), [assembly_run_storage](../../docs/assembly_run_storage.md) and [decisions](../../docs/decisions.md) hold the details, and the website's pages [assembly line](../../website/src/content/docs/concepts/assembly-line.md) and [pipeline file](../../website/src/content/docs/specs/pipeline-file.md) say the same for whoever writes a line.

## Versions

- `POST /assembly-lines` creates an assembly line with its first version.
- An assembly line is never edited in place: `PUT /assembly-lines/{id}` stores a new version, which is named by a hash of its content, and answers that hash.
- Putting the content of the latest version changes nothing, and putting the content of an older version makes that version the latest again under the hash it had.
- A version never changes once it is stored, and archiving removes no version, so a run of an archived version keeps reading it.
- A run keeps the version it started with, so a newer version changes later runs only.
- `GET /assembly-lines` lists the latest version of every assembly line that is not archived, `?name=<id>` narrows the list to that one line, and `GET /assembly-lines/{id}` answers the latest version of one, with its argument schema and its start events, or 404 for a line the floor does not hold or that is archived.
- `GET /assembly-lines/{id}/versions` answers every version of the assembly line, the archived ones included, newest first by when each was last put, and `GET /assembly-lines/{id}/versions/{hash}` answers that one version.
- `POST /assembly-lines` under an id the floor already holds stores a new version like a put and answers 201.
- The hash that names a version leaves out the prose of the line, which is every `description` and `outcomeDescriptions`, and ignores the order of the keys, and it changes when the order of the nodes or of the edges changes.

## A repository's own version

- `PUT /assembly-lines/{id}/repos/{repo}` stores a version of the assembly line for that repository alone, and it leaves the floor-wide versions as they were.
- A repository's own version is refused with 409 when the assembly line has no floor-wide version that is not archived, and with 400 when its body is not a valid assembly line or the repository's name holds an `@`.
- The routes of a repository's own version read the repository's name with its case folded.
- A start that names no `lineHash` runs the repository's own version when the repository of the start has one that is not archived, and the floor-wide version otherwise.
- The events that start an assembly line are read from the floor-wide line alone, so a repository's own version changes what runs and never what starts it.
- The `lineHash` of a start may name a version of the floor-wide line or of the own version of the start's repository.
- `GET /assembly-lines/{id}/repos/{repo}` answers the repository's latest version, or 404 when the repository has none, and `GET /assembly-lines/{id}/repos/{repo}/versions` answers the repository's versions, newest first.

## Archiving

- `DELETE /assembly-lines/{id}` archives the assembly line and answers 204, also for a line the floor does not hold or one that is already archived, and it is refused with 409 while a run is open on the line.
- A start of an archived assembly line is refused, as is a start whose `lineHash` names a version of an archived line, and the start route answers 400.
- `DELETE /assembly-lines/{id}/repos/{repo}` archives the repository's own versions and leaves the floor-wide line untouched, so the next start for that repository runs the floor-wide version.
- Archiving a repository's own versions is refused with 409 while that repository has an open run on one of them.
- A start whose `lineHash` names a repository's own version that was archived is refused like a start of an archived line.
- Once the floor-wide line is archived, a start for a repository that has its own version is refused like any other, though that version is still stored.
- Putting an archived assembly line brings it back: the version that was put is live and the latest, and its other versions stay archived.
- A start by hand reopens a settled run of an archived assembly line, because a run reads its own version by its hash.

## The check of a line

- The floor checks an assembly line when it is put, and a line that breaks a rule is refused: nothing of it is stored, and the route answers 400 with the detail `invalid line "<id>" body` and every problem at once.
- The `entry`, the `exit`, the `fail` and both ends of every edge must each name a node of the line, and a node id must be unique in the line.
- The `fail` node must be neither the entry nor the exit, the exit and the fail node must have no outgoing edge, and every other node must have one.
- Every node must be reachable from the entry or from a node that sets `start`.
- The station a node names must be one the floor holds when the line is put, and a node that declares `reports` must name a station.
- Every outcome a station lists must have an edge at its node, unless the node has an `always` edge or pins its station as `name@hash`.
- A cycle must contain an edge with `iteration_max` or `unattended_max`, a `human` station or a station pinned as `name@hash`.
- Every key of `start.args` must be a declared argument, and at most one argument may be marked as the subject.
- Inside a line the floor drops a key it does not know and says nothing, and it does not check the `on` of an edge against the outcomes of the station.
- A required need of a node must be an argument, a file of the line, or an item that a station produces on every path from the entry, or from a node that sets `start`, into that node.
- A need of kind `git` must be an argument of kind `git`.
- A required need of a node that sets `start` must be an argument or a file of the line.
- The check of the needs follows the `bind` of the node, and it skips a need that is optional, a need with `collect`, a need whose name in the bag is `previous_error`, `previous_failures` or `item`, and every node whose station is pinned as `name@hash`.
- The check of the needs counts a station as producing every item it declares whatever outcome it reports, and it does not know when a person acts, so a required `fresh` need that nothing produces after a human node passes the check and is refused when its visit opens.
- A line may hold two edges that leave one node on the same outcome, and the walk always takes the one listed first.
- A line may name a station on its exit or on its fail node, and that station never runs, because the walk opens no visit there.
- A line must hold `args`, its `start` must hold `args` when it has a `start`, each `iteration_max` and `unattended_max` must be a whole number above 0, and a line may leave out `fail`.
