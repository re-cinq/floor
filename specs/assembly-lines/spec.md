# Assembly lines

An assembly line is a definition: it lists nodes, the edges between them, the arguments a run starts with and the events that start one, and it describes work and does none. This spec says how an assembly line is stored as versions named by their content, what a repository's own version of a line is and which version a start then runs, what archiving does, and which lines are refused when they are written. The version a start pins with a `lineHash` is in [starting](../starting/spec.md), and how a run walks its line is in [runs](../runs/spec.md). The design pages [api_sketch](../../docs/api_sketch.md), [assembly_run_storage](../../docs/assembly_run_storage.md) and [decisions](../../docs/decisions.md) hold the details, and the website's pages [assembly line](../../website/src/content/docs/concepts/assembly-line.md) and [pipeline file](../../website/src/content/docs/specs/pipeline-file.md) say the same for whoever writes a line.

## Versions

- `POST /assembly-lines` creates an assembly line with its first version.
- An assembly line is never edited in place: `PUT /assembly-lines/{id}` stores a new version, which is named by a hash of its content, and answers that hash.
- Putting the content of a version the assembly line already has changes nothing.
- A version never changes once it is stored, and archiving removes no version, so a run of an archived version keeps reading it.
- A run keeps the version it started with, so a newer version changes later runs only.
- `GET /assembly-lines` lists the latest version of every assembly line, and `GET /assembly-lines/{id}` answers the latest version of one, with its argument schema and its start events.
- `GET /assembly-lines/{id}/versions` answers every version of the assembly line, newest first, and `GET /assembly-lines/{id}/versions/{hash}` answers that one version.

## A repository's own version

- `PUT /assembly-lines/{id}/repos/{repo}` stores a version of the assembly line for that repository alone, and it leaves the floor-wide versions as they were.
- A repository's own version is refused with 409 when the assembly line has no floor-wide version that is not archived, and with 400 when its body is not a valid assembly line or the repository's name holds an `@`.
- The routes of a repository's own version read the repository's name with its case folded.
- A start that names no `lineHash` runs the repository's own version when the repository of the start has one that is not archived, and the floor-wide version otherwise.
- The events that start an assembly line are read from the floor-wide line alone, so a repository's own version changes what runs and never what starts it.
- The `lineHash` of a start may name a version of the floor-wide line or of the own version of the start's repository.
- `GET /assembly-lines/{id}/repos/{repo}` answers the repository's latest version, or 404 when the repository has none, and `GET /assembly-lines/{id}/repos/{repo}/versions` answers the repository's versions, newest first.

## Archiving

- `DELETE /assembly-lines/{id}` archives the assembly line, and it is refused with 409 while a run is open on the line.
- A start of an archived assembly line is refused, as is a start whose `lineHash` names a version of an archived line, and the start route answers 400.
- `DELETE /assembly-lines/{id}/repos/{repo}` archives the repository's own versions and leaves the floor-wide line untouched, so the next start for that repository runs the floor-wide version.
- Archiving a repository's own versions is refused with 409 while that repository has an open run on one of them.
- A start whose `lineHash` names a repository's own version that was archived is refused like a start of an archived line.
- Once the floor-wide line is archived, a start for a repository that has its own version is refused like any other, though that version is still stored.

## The check of a line

- The floor checks an assembly line when it is put, and a line that breaks a rule is refused: nothing of it is stored, and the route answers 400 with every problem at once.
- The `entry`, the `exit`, the `fail` and both ends of every edge must each name a node of the line, and a node id must be unique in the line.
- The `fail` node must be neither the entry nor the exit, the exit and the fail node must have no outgoing edge, and every other node must have one.
- Every node must be reachable from the entry or from a node that sets `start`.
- The station a node names must be one the floor holds when the line is put, and a node that declares `reports` must name a station.
- Every outcome a station lists must have an edge at its node, unless the node has an `always` edge or pins its station as `name@hash`.
- A cycle must contain an edge with `iteration_max` or `unattended_max`, a `human` station or a station pinned as `name@hash`.
- Every key of `start.args` must be a declared argument, and at most one argument may be marked as the subject.
- Inside a line the floor drops a key it does not know and says nothing, and it does not check the `on` of an edge against the outcomes of the station.
