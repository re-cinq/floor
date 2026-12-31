# Fan-out

A fan-out runs one node of an assembly line once for each entry of a list that another node produces, and folds those visits into one before the walk goes on. This spec says how the list is read, how a branch opens and what it is given, when the walk goes on and with which outcome, what a later node collects, and which fan-outs the floor refuses in a line. The website's page [run semantics](../../website/src/content/docs/specs/run-semantics.md) says it in its section "Fan-out", the cookbook page [fan-out](../../website/src/content/docs/cookbook/fan-out.md) shows a line that uses one, and the design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details of the store. How a run walks its line and opens its other visits is in [runs](../runs/spec.md).

## The list

- A node with `fanout` produces a list, and the body, which is the node that `fanout.to` names, runs once for each entry of that list.
- The list is the value that `fanout.over` names among what the station of the node produces, and it is read as a JSON array of strings.
- An entry that is not a string is dropped, and text that is not a JSON array is an empty list.
- When a node with `fanout` reports any outcome other than `success`, the walk takes the edge of that outcome and starts no branch.
- A node with `fanout` that reports `success` without the value that `fanout.over` names lists nothing, like text that is not a JSON array. ([validated by launches the join at iteration 1 and no branch](../../packages/assembly-lines/src/transition-fanout-unlisted.test.ts#L20), [validated by starts the join and no branch when the source reports success with no list](../../packages/store/src/assembly-run-store-fanout-rounds.test.ts#L114), [validated by finishes the run as success when split reports success with no items](../../apps/api/src/engine/dispatcher-fanout-rounds.test.ts#L48))

## Branches

- Each branch is a visit of the body, and the entry the branch runs for fills the `item` need that the station of the body declares.
- The walk starts every branch of a fan-out at once.
- The step that starts the branches starts the ones a crash left unstarted.
- The visit of a branch is unique by its run, its node, its iteration and its branch, so a redelivered start event of a branch opens no second visit and dispatches nothing twice.
- The entry of a branch is read from the list that the newest successful visit of the fanning-out node produced.
- A start of a branch whose place is beyond that list is refused with `the list "V" has no entry N`, and the run settles as `error`.
- A start by hand at the body of a fan-out names no branch, so the `item` need is not filled, and the start is refused unless the bag itself holds an `item`.

## The join

- The walk goes on from the body, by the body's own edges, when every branch has reported, and not before.
- The branches of one fan-out count as one visit of the body.
- The outcome of that visit is `success` when every branch reported `success`, and `failed` otherwise, whatever else a branch reported.
- The outcome is decided when all the branches have reported, so a branch that failed does not cancel the others.
- Of several branches that report together, the last to commit sees them all, and the node after the body is launched once.
- An empty list runs no branch, and the walk goes on as if the body reported `success`.
- The branches of one fan-out, and a pass over an empty list, count as one visit of the body toward the 200 visits that a run may make with no person acting. ([validated by launches the join when 198 visits and one fan-out of 3 branches make 199](../../packages/assembly-lines/src/transition-fanout-ceiling.test.ts#L31), [validated by halts on maxNodes when 199 visits and one fan-out of 3 branches make 200](../../packages/assembly-lines/src/transition-fanout-ceiling.test.ts#L37), [validated by counts an empty pass as 1 visit, halting at maxNodes 2 after the source](../../packages/assembly-lines/src/transition-fanout-ceiling.test.ts#L71))
- A pass over an empty list takes the iteration of the body that a visit there would have had, so the next fan-out to the body gets the iteration after it. ([validated by launches the join at iteration 2 when the source listed nothing on iteration 2](../../packages/assembly-lines/src/transition-empty-fanout.test.ts#L15), [validated by fans out at iteration 3 in the round after an empty second round](../../packages/assembly-lines/src/transition-empty-fanout.test.ts#L31))

## Collecting

- A later need with `collect: <name>` is filled with a JSON array of what each branch of the latest round produced under that name, in the order of the list. ([validated by collects [] at iteration 2 when the second round lists []](../../packages/store/src/assembly-run-store-fanout-rounds.test.ts#L62), [validated by collects [] at iteration 2 when the second round reports success with no list](../../packages/store/src/assembly-run-store-fanout-rounds.test.ts#L87), [validated by hands the join every branch's output in branch order, however they reported](../../packages/store/src/assembly-run-store-fanout.test.ts#L122))
- A value that a branch produced is collected as it is, and a file that a branch produced is collected as its text.
- A branch that produced nothing under that name is left out of the array, so the array can be shorter than the list. ([validated by collects r2-a and r2-c when the second of 3 branches produced nothing](../../packages/store/src/assembly-run-store-fanout-rounds.test.ts#L95))

## Rules of a fan-out

- The floor refuses a line in which `fanout.to` names no node, and says `node "X" fans out to "T", which is not a node`.
- The floor refuses a line in which `fanout.over` is not a `value` that the station of the node produces, when the node names a station that is not pinned, and says `node "X" fans out over "V", which its station does not produce as a value`.
- The floor refuses a line in which a node with `fanout` has no `success` edge to its body, and says `node "X" fans out to "T" but has no success edge to it`.
- The floor refuses a line in which one node is the body of more than one fan-out, and says `node "T" is the body of more than one fan-out`.
- The floor refuses a line in which the body of a fan-out fans out itself, and says `node "T" is the body of a fan-out and cannot fan out itself`.
- The floor refuses a line in which the body of a fan-out has neither an edge for `failed` nor an `always` edge, and says `node "T" is the body of a fan-out and needs an edge for failed`.
- The floor refuses a line in which a `collect` names an item that no fan-out body produces, and says `node "X" collects "c", which no fan-out body produces`.
- The floor refuses a line in which a `collect` names an item that the bodies of two fan-outs produce, and says `node "X" collects "c", which more than one fan-out body produces`.
- The checks of `fanout.over` and of `collect` are skipped for a station pinned as `name@hash`, and a node with `fanout` and no station passes the check of `fanout.over`.
