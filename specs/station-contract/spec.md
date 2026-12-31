# Station contract

The station contract is all a station author sees of Floor: a brief going in and a report coming out. This spec says what a station declares, what a report may say, how the bag fills a need and what a visit fixes when it opens. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details.

## What the visits hold

- What the bag of a run holds is derived from the run's start items and its visits, and is stored nowhere else.
- Each visit records the station version and the agent definition version it resolved to when it opened.

## What a station declares

- A station version declares, by name, what it needs, what it produces and the outcomes it can report.
- A station that declares no outcomes can report `success` and `failed`.

## Reports

- A report carries one outcome, and it is one of the outcomes the station of the visit declared.
- No station can report `cancelled`, because only the store closes a visit as cancelled.
- The sender of a report sends it again until the deadline of the visit.
- A report that arrives again for a visit that already holds an equal report changes nothing.

## The bag

- The bag of a run starts as its start items, and what each reported visit produced is merged into it in visit order, where a later item replaces an earlier one of the same name.
- The bag is the only channel between stations, and no item ever leaves it.
- A need is filled from the bag when the visit opens, by the item last produced under its name, however long ago that was.
- A need that asks for a fresh item is filled only by an item that was produced by the visit at which a person last acted on the run, or by a later visit.

## Opening a visit

- A visit opens on the station version its node pins, and on the latest version when the node pins none.
- The brief of a visit is frozen when the visit opens.
- A visit of an agent station or a service station gets a deadline when it opens, and a visit of a human station gets none.
