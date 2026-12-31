# The live feed

A viewer watches one run as it happens over a WebSocket, and a second WebSocket says which runs of the whole floor started or changed. This spec says who may open the feed of a run, what a viewer is sent and in which order, how a replay from `after` works, when the floor closes or drops a viewer, how the branches of a fan-out appear, and what the socket for the list of runs says. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the journal and its notices under "The run journal", the [API sketch](../../docs/api_sketch.md) holds the frames and the close codes under "Live", and the website's page [HTTP API](../../website/src/content/docs/reference/http-api.md) lists the route. What the journal records is in [costs](../costs/spec.md), that its numbers are never skipped is in [presence](../presence/spec.md), and what each kind of caller reaches is in [security](../security/spec.md).

## Opening the feed

- `GET /assembly-runs/{id}/live` is a WebSocket on which one connection follows one run, with no channels and nothing to subscribe to.
- The floor takes up the upgrade of every caller and refuses a viewer by a close code, never by an HTTP status.
- The floor closes with 4401 a caller who presents no service token, and it refuses a visit token the same way.
- The floor closes with 4404 when no run has the id, and with 4400 when `after` is not a whole number.
- A run has at most 16 viewers at once, and the floor closes one more with 4429.

## Replay and following

- The floor replays the journal of the run from `after`, in the order of the numbers, and an `after` that is 0 or absent replays from the start of the run.
- When the replay is over the floor says `caught_up`, once for a connection, and from then on it sends each entry as it happens.
- A viewer is sent the entries after its cursor one after the other, none twice and none skipped, so a viewer that lost its connection comes back with the last number it saw and misses nothing.
- An entry is sent as a frame that carries its number and is named after its kind: `record`, `visit_opened`, `visit_claimed`, `visit_gave_up`, `visit_reported`, `run_settled` or `run_reopened`.
- What a viewer says is answered `unsupported`.
- The floor announces an entry when the transaction that wrote it commits, so a viewer is sent no entry that cannot be read.
- When the floor loses the connection it listens on, it listens again and has every viewer read again from its cursor, since the notices sent in between were missed.

## Closing

- A `run_settled` frame is the last frame of a run that settles while it is watched, and the floor then closes with 1000.
- A viewer of a run that settled before it was watched is sent the replay up to the settling, where the journal ends, and is then closed with 1000.
- A `run_reopened` frame follows the `run_settled` frame of a run that a start by hand reopened.
- A run that settled before the floor kept a journal replays nothing and closes with 1000.
- The floor closes with 1001 when it is stopping and with 1011 when it could not read the run, and after either the viewer comes back with its cursor.
- A viewer that reads slower than its run writes is dropped without a close code once 4 MB wait for it.
- The floor pings every 25 seconds, and it drops a viewer that did not answer the ping before.

## Fan-out

- The feed shows the branches of a fan-out as visits of one node.

## The list of runs

- `GET /assembly-runs/live` is a second WebSocket, which says which run started and which run changed, by its id, and nothing of what happened in it.
- The list socket sends `resync` first and after any gap, and it has no cursor and replays nothing that was missed.
- The list socket sends `run_started` when a run is created, and `run_changed` when a visit opens, a visit reports, the run settles or the run is reopened.
- A record is never announced on the list socket.
- The floor closes the list socket with 1001 when it is stopping and with 4401 for a caller who presents no service token.
