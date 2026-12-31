# The check of needs and what the check of a line lets pass

The floor checks an assembly line when it is put, and [assembly-lines](../assembly-lines/spec.md) lists the rules of that check about nodes, edges, stations and cycles, while [fan-out](../fan-out/spec.md) lists the rules about a fan-out. This spec says what the check requires of the needs of a node, which needs it leaves alone, which shapes of a line it accepts though the walk cannot run them, and what a person who puts a line may rely on once the check has accepted it. The website's page [pipeline file](../../website/src/content/docs/specs/pipeline-file.md) describes the check for whoever writes a line. How a run walks its line is in [runs](../runs/spec.md).

## Needs

- The floor refuses a line in which a required need of a node is neither an argument, nor a line file, nor produced by a station on every path into that node from the entry or from a node that sets `start`, and says `node "X" needs "n", which is not seeded at start and not produced on every path into it`.
- The floor refuses a line in which a `git` need is not an argument of kind `git`, and says `node "X" needs "n" as kind "git", which nothing in the line seeds`.
- The floor refuses a line in which a node that sets `start` has a required need that is neither an argument nor a line file, and says `node "X" starts by its own event, so its need "n" must be seeded at start`.
- The check of needs reads a need under the name that the `bind` of its node gives it.
- The check of needs skips a need that is optional, a need with `collect`, and a need whose name in the bag is `previous_error`, `previous_failures` or `item`.
- The check of needs skips every node whose station is pinned as `name@hash`.
- The check of needs counts a station as producing every item it declares, whatever outcome the station reports.
- The check of needs does not know when a person acts, so it accepts a required `fresh` need that nothing produces after a human node.

## What the check accepts

- The check accepts two edges that leave one node on the same outcome, the walk takes the one listed first, and the node the second leads to counts as reachable.
- The check accepts two edges between the same two nodes.
- The check accepts a station named at the exit or at the fail node, and the walk opens no visit there, so that station never runs.
- The check judges a cycle only when the cycle holds a node with a station, so it accepts a cycle of markers alone.
- The check accepts an edge into the body of a fan-out from a node other than the one that fans out to it, and it accepts the body of a fan-out as the entry of the line.
- The check accepts two nodes that answer to the same start event name, and the floor opens the one listed first when the walk starts the other.

## When a visit opens

- A required need named `previous_error` or `previous_failures` is judged missing when its visit opens, because the floor adds what failed before only after it has judged the needs.
- A required need named `item` at a node that is not opened as a branch of a fan-out is judged missing when its visit opens, unless the bag itself holds an `item`.
- A visit that the floor opened in the place of another node ends its run as `error` when it reports, because the walk expects the other node.

## The promise

- A run of a line that the check accepts does not settle as `error` for a reason that the check could have seen in the line.
