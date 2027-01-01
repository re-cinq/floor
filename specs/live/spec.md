# The live feed

A viewer watches one run as it happens over a WebSocket, and a second WebSocket says which runs of the whole floor started or changed. This spec says who may open the feed of a run, what a viewer is sent and in which order, how a replay from `after` works, when the floor closes or drops a viewer, how the branches of a fan-out appear, and what the socket for the list of runs says. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the journal and its notices under "The run journal", the [API sketch](../../docs/api_sketch.md) holds the frames and the close codes under "Live", and the website's page [HTTP API](../../website/src/content/docs/reference/http-api.md) lists the route. What the journal records is in [costs](../costs/spec.md), that its numbers are never skipped is in [presence](../presence/spec.md), and what each kind of caller reaches is in [security](../security/spec.md).

## Opening the feed

- `GET /assembly-runs/{id}/live` is a WebSocket on which one connection follows one run, with no channels and nothing to subscribe to.
- The floor takes up the upgrade of every caller and refuses a viewer by a close code, never by an HTTP status.
- The floor closes with 4401 a caller who presents no service token, and it refuses a visit token, a cluster token and a gateway token the same way.
- The floor closes with 4404 when no run has the id, and with 4400 when `after` is not a whole number.
- A replica lets at most 16 viewers watch one run at once, each replica counts the viewers it holds itself, and it closes one more with 4429. ([validated by closes with 4429 for a third viewer of a run that may have 2](../../apps/api/src/live/live-limits.test.ts#L37), [validated by serves 2 of 8 viewers that open together and closes the other 6 with 4429](../../apps/api/src/live/live-limits.test.ts#L46), [validated by closes with 4429 for a third viewer that names the run of 2 viewers in capitals](../../apps/api/src/live/live-limits.test.ts#L56))
- The floor checks a caller in this order and closes with the code of the first check that fails: the token, then `after`, then the number of viewers, then the run.
- An `after` that is given and empty is refused with 4400.
- A viewer that is gone is not counted among the viewers of its run. ([validated by gives the place 1 of 2 viewers left to only 1 of the next 2](../../apps/api/src/live/live-limits.test.ts#L74), [validated by closes with 4404 for each of 3 viewers in turn of a run that does not exist, where 2 may watch](../../apps/api/src/live/live-limits.test.ts#L66), [validated by starts no listening for it, and serves the next 2 viewers of a run that may have 2](../../apps/api/src/live/live-left-during-read.test.ts#L53))
- An upgrade on a path that is neither the feed of a run nor the list of runs is answered with the HTTP status 404 and no WebSocket.

## Replay and following

- The floor replays the journal of the run from `after`, in the order of the numbers, and an `after` that is 0 or absent replays from the start of the run.
- When the replay is over the floor says `caught_up`, once for a connection, and from then on it sends each entry as it happens.
- A viewer is sent the entries after its cursor one after the other, none twice and none skipped, so a viewer that lost its connection comes back with the last number it saw and misses nothing.
- An entry is sent as a frame that carries its number and is named after its kind: `record`, `visit_opened`, `visit_claimed`, `visit_gave_up`, `visit_reported`, `run_settled` or `run_reopened`.
- What a viewer says is answered `unsupported`.
- The floor announces an entry when the transaction that wrote it commits, so a viewer is sent no entry that cannot be read.
- When the floor loses the connection it listens on, it listens again and has every viewer read again from its cursor, since the notices sent in between were missed.
- `caught_up` carries the number of the last entry the viewer was sent, which is its own `after` when nothing was replayed.
- A `run_settled` frame carries the run as it settled at that entry, in a replay as when it was sent live. ([validated by replays cancelled, no longer wanted, at 00:00 once a start by hand has reopened the run](../../packages/store/src/run-journal-settling.test.ts#L43), [validated by replays cancelled at 00:00 and then error at 01:00 for a run settled twice](../../packages/store/src/run-journal-settling.test.ts#L51), [validated by replays to a later viewer the run_settled frame a live one got, once the run is reopened](../../apps/api/src/live/live-socket.test.ts#L193))
- A `visit_opened` frame shows its visit with no report and no worker, and every other frame of a visit shows the visit as it is when the journal is read.
- The floor ends the connection of a viewer that says more than 4096 bytes in one message.
- On a database that holds more than one floor, a viewer is sent only the entries of its own floor.
- The floor tries to listen again 250 ms after it lost the connection it listens on, doubles the wait after each failure up to 10 seconds, and starts again at 250 ms once it listens.

## Closing

- A `run_settled` frame is the last frame of a run that settles while it is watched, unless a late report was journalled before the floor read on, and the floor then closes with 1000. ([validated by sends the run's settling last](../../apps/api/src/live/live-socket.test.ts#L137), [validated by closes with 1000 once the run has settled](../../apps/api/src/live/live-socket.test.ts#L146), [validated by closes with 1000 when run_settled and a late visit_reported arrive in one read](../../apps/api/src/live/run-feed-reopened.test.ts#L99))
- A viewer of a run that settled before it was watched is sent the replay to the end of the journal and is then closed with 1000, unless a start by hand has reopened the run by then. ([validated by sends visit_opened and then run_settled, the whole journal, to a viewer of a run cancelled before it was watched](../../apps/api/src/live/live-socket.test.ts#L162), [validated by replays a run that settled before it was watched, and closes with 1000](../../apps/api/src/live/live-socket.test.ts#L154), [validated by ends the replay with caught_up and stays open](../../apps/api/src/live/run-feed-reopened.test.ts#L66), [validated by sends a record journalled after caught_up](../../apps/api/src/live/run-feed-reopened.test.ts#L74), [validated by closes with 1000 after caught_up when it settled again and then got a visit_reported entry](../../apps/api/src/live/run-feed-reopened.test.ts#L86))
- A `run_reopened` frame follows the `run_settled` frame of a run that a start by hand reopened.
- A run that settled before the floor kept a journal replays nothing and closes with 1000.
- The floor closes with 1001 when it is stopping and with 1011 when it could not read the run, and after either the viewer comes back with its cursor.
- A viewer that reads slower than its run writes is dropped without a close code once 4 MB wait for it.
- The floor pings every 25 seconds, and it drops a viewer that did not answer the ping before.
- A viewer whose replay ends at a `run_settled` entry is closed with 1000 and is told no `caught_up`.
- The journal of a settled run gets a `visit_reported` entry after its `run_settled` entry when the sweeper fails a visit that a cancel left open, and a viewer that comes later is sent that entry too, then `caught_up`, then the close with 1000.
- A viewer that the floor closed at the settling of its run learns of a reopening only by connecting again.
- A viewer whose feed cannot start listening is dropped without a close code, and the floor serves the next viewer once it can listen again. ([validated by tells the next $kind of run-7's notice once the database answers](../../packages/store/src/run-notifier-first-listen.test.ts#L96), [validated by refuses $kind and leaves 0 listener connections](../../packages/store/src/run-notifier-first-listen.test.ts#L154))

## Fan-out

- The feed shows the branches of a fan-out as visits of one node, and the visit of each frame carries the index of its branch.

## The list of runs

- `GET /assembly-runs/live` is a second WebSocket, which says which run started and which run changed, by its id, and nothing of what happened in it.
- The list socket sends `resync` first and after any gap, and it has no cursor and replays nothing that was missed.
- The list socket sends `run_started` when a run is created, and `run_changed` for every entry that the journal of a run gets but a record: a visit that opens, a dispatch that is claimed, a dispatch that is dead-lettered, a report, a settling and a reopening.
- A record is never announced on the list socket.
- The floor closes the list socket with 1001 when it is stopping and with 4401 for a caller who presents no service token, a visit token and a cluster token included.
