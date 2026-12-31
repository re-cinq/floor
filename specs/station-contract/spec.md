# Station contract

The station contract is all a station author sees of Floor: a brief going in and a report coming out. This spec says what a station declares, what a report may say, how the bag fills a need and what a visit fixes when it opens. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, and the website's pages [station](../../website/src/content/docs/concepts/station.md), [the bag](../../website/src/content/docs/concepts/bag.md) and [run semantics](../../website/src/content/docs/specs/run-semantics.md) say the same for whoever writes a line. How a run walks from one visit to the next, and what happens when a node cannot be opened, is in [runs](../runs/spec.md).

## What a station declares

- A station version declares, by name, what it needs, what it produces and the outcomes it can report.
- A station that declares no outcomes can report `success` and `failed`.
- A report that gives a `value` item a value outside the `enum` its station declares for that item is answered 400 by `POST /events`.
- An agent that gives a `value` item a value outside its `enum` fails its visit.

## Reports

- A report carries one outcome, and it is one of the outcomes the station of the visit declared.
- The store takes a report whose outcome is any text that is not empty, and the walk takes the edge for that outcome even when the station did not declare it.
- No station can report `cancelled`, because only the store closes a visit as cancelled.
- The sender of a report sends it again until the deadline of the visit.
- A report that arrives again for a visit that already holds an equal report changes nothing.

## The bag

- What the bag of a run holds is derived from the run's start items and from what its reported visits produced, and is stored nowhere else.
- The bag of a run starts as its start items, and what each reported visit produced is merged into it in visit order, where a later item replaces an earlier one of the same name.
- The bag is the only channel between stations, and no item ever leaves it.
- A need is filled, when its visit opens, by the item the bag holds under its name, however long ago that item was produced.
- When the bag holds the item under another name, the `bind` of the node fills the need from the item of that name.
- A need marked optional is left empty when the bag has no such item.
- A need that asks for a fresh item is filled only by an item that was produced by the visit at which a person last acted on the run or by a later visit, and until a person acts every item is fresh.
- A visit a person starts by hand opens with nothing fresh, so a required need that asks for a fresh item refuses it.

## Opening a visit

- Each visit records the station version and the agent definition version it resolved to when it opened.
- A visit opens on the station version its node pins, and on the latest version when the node pins none.
- The brief of a visit is frozen when the visit opens, so a need keeps the item it was given even when a later visit replaces that item.
- A visit of an agent station or a service station gets a deadline when it opens, and a visit of a human station gets none.
- A visit that is past its deadline has failed.
