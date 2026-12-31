# The check of needs and what the check of a line lets pass

The floor checks an assembly line when it is put, and [assembly-lines](../assembly-lines/spec.md) lists the rules of that check about nodes, edges, stations and cycles, while [fan-out](../fan-out/spec.md) lists the rules about a fan-out. This spec says what the check requires of the needs of a node, which needs it leaves alone, which shapes of a line it accepts and which it refuses because the walk cannot run them, and what a person who puts a line may rely on once the check has accepted it. The website's page [pipeline file](../../website/src/content/docs/specs/pipeline-file.md) describes the check for whoever writes a line. How a run walks its line is in [runs](../runs/spec.md). How a need named `previous_error` or `previous_failures` is filled is in [placeholders](../placeholders/spec.md).

## Needs

- The floor refuses a line in which a required need of a node is neither an argument, nor a line file, nor produced by a station on every path into that node from the entry or from a node that sets `start`, and says `node "X" needs "n", which is not seeded at start and not produced on every path into it`.
- The floor refuses a line in which a `git` need is not an argument of kind `git`, and says `node "X" needs "n" as kind "git", which nothing in the line seeds`.
- The floor refuses a line in which a node that sets `start` has a required need that is neither an argument nor a line file, and says `node "X" starts by its own event, so its need "n" must be seeded at start`.
- The check of needs reads a need under the name that the `bind` of its node gives it.
- The check of needs skips a need that is optional, a need with `collect`, and a need whose name in the bag is `previous_error` or `previous_failures`.
- The floor fills a required need named `item` at the body of a fan-out that only the `success` edge of its source leads to, and at any other node the check judges such a need like any other and says `node "X" needs "item", which only a branch of a fan-out is given`. ([validated by refuses "item" at a node no fan-out runs](../../packages/assembly-lines/src/line-run-ends.test.ts#L110))
- The check of needs skips every node whose station is pinned as `name@hash`.
- The check of needs counts a station as producing every item it declares, whatever outcome the station reports.
- The check of needs does not know when a person acts, so it accepts a required `fresh` need that nothing produces after a human node.

## What the check accepts

- The check accepts two edges that leave one node on the same outcome, the walk takes the one listed first, and the node the second leads to counts as reachable.
- The check accepts two edges between the same two nodes.
- The check accepts a station named at the exit or at the fail node, and the walk opens no visit there, so that station never runs.
- The check judges a cycle of markers alone like any other cycle, so it refuses one with no limit. ([validated by refuses the markers "m1" and "m2" going round with no iteration_max](../../packages/assembly-lines/src/line-run-ends.test.ts#L76))
- The check accepts an edge into the body of a fan-out from a node other than the one that fans out to it, and the body of a fan-out as the entry of the line, when the station of the body does not require `item`. ([validated by accepts a body with a retry edge when it requires no "item"](../../packages/assembly-lines/src/line-run-ends.test.ts#L153))
- The floor refuses a line in which two nodes answer to the same start event name, and says `nodes "X" and "Y" both start by "<event>"`. ([validated by refuses two nodes that both name "manual.go" as their start](../../packages/assembly-lines/src/line-run-ends.test.ts#L184))

## When a visit opens

- A required need named `item` at a node that is not opened as a branch of a fan-out is judged missing when its visit opens, unless the bag itself holds an `item`.

## The promise

- A run of a line that the check accepts does not settle as `error` for a reason that the check could have seen in the line, but for two it leaves to the run: a required need whose producer reported an outcome without it, and a `fresh` need that nothing produced after a person acted.
