# Sweep

The floor acts by itself when nobody reports. This spec says what deadline a visit is given, what the sweeper does with a visit past its deadline and with a dispatch nobody claimed, what a cluster agent does with an agent that ended without a report, what the loop reaps and when, and how a replica says whether it runs the loop. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, [decisions](../../docs/decisions.md) records why, and the website's pages [run semantics](../../website/src/content/docs/specs/run-semantics.md) and [metrics](../../website/src/content/docs/reference/metrics.md) say the same for whoever writes a line or reads the numbers. That a visit gets a deadline at all is in [station-contract](../station-contract/spec.md), how a blob is stored and what a visit's token reads is in [blobs](../blobs/spec.md), the queue and its claims are in [dispatch](../dispatch/spec.md), and the loop's lease and the retention of events are in [events](../events/spec.md).

## Deadlines

- The deadline of a visit is the moment it opened plus its queue wait plus its timeout.
- The deadline of an agent visit is 30 minutes of waiting to be claimed plus the `timeout_minutes` of its agent definition, and the deadline of a service visit is 60 minutes.
- When the subsystem restarts the agent of a visit on its fallback model, the deadline of the visit moves to that moment plus the agent's timeout.
- `GET /station-runs/{id}` answers the visit with its deadline, which is null for a visit of a human station.

## The sweeper

- The floor reports a visit past its deadline `failed` with the error `timeout`.
- The sweeper writes that report, and the report on a dispatch past its queue wait, through the store's report, so the walk takes the edge that leaves the node on `failed`.
- The sweeper never fails a visit of a human station, which has no deadline to pass.
- A visit that a cancel left open in a settled run is reported `failed` with `timeout` once its deadline passes, and the run keeps its outcome.
- A dispatch that no worker claimed within 30 minutes of when one first could, which is when it was enqueued or when a hold of its model provider ended, fails its visit with the error `unclaimed: no worker offers <tags>`, and the dispatch is dead-lettered with the same words. ([validated by finds the old unclaimed dispatch, but not one exactly at the window's edge nor an acked or dead one](../../packages/store/src/events-unclaimed-dispatches.test.ts#L24), [validated by lists a dispatch held until minute 35 once it is 1 ms past minute 65](../../packages/store/src/events-unclaimed-dispatches.test.ts#L107), [validated by fails it as unclaimed when no worker ever claimed it](../../apps/api/src/engine/sweep-unclaimed.test.ts#L69), [validated by fails it as unclaimed 1 ms past minute 64](../../apps/api/src/engine/sweep-unclaimed.test.ts#L131))
- A dispatch that a worker claimed and failed back is tried again with a backoff, and the sweeper does not fail its visit as one that no worker offers. ([validated by lists nothing at minute 120 for a dispatch claimed and failed back at minute 29](../../packages/store/src/events-unclaimed-dispatches.test.ts#L82), [validated by leaves it with its launch error and 1 attempt when a worker failed it back at minute 29, and hands it out again](../../apps/api/src/engine/sweep-unclaimed.test.ts#L90), [validated by pushes availableAt into the future, with backoff](../../packages/store/src/events.test.ts#L284))
- An open visit whose dispatch is dead is reported `failed` with the last error of the dispatch at the next pass of the sweeper, so it does not wait for its deadline. ([validated by reports failed with station run names the secret NPM_TOKEN before the visit's deadline](../../apps/api/src/engine/sweep.test.ts#L172))
- The sweeper leaves alone a visit that somebody else reported in the meantime and goes on to the next.

## An agent that ended without a report

- A cluster agent lists its Agents once a minute and posts a failed end to the sink of each visit whose Agent has been finished for two minutes with no report.
- The cluster agent never posts a success for an Agent that ended without a report.
- The cluster agent posts as the visit, with the token its own dispatch wrote, and a visit it holds no token for gets no report from it.
- `POST /station-runs/{id}/sink` answers 409 for a visit that has already reported.
- The two minutes count from the completion time the Agent's status carries, and for a status that carries none from the moment the cluster agent first saw the Agent finished.
- The failed end says `the agent ended (<phase>) and its report never arrived`, with the failure reason and the exit code when the Agent gives them.
- The cluster agent tells the floor of an ended Agent once while the Agent stays listed, and it tells again only a visit the floor could not be reached for.
- The cluster agent remembers what it told only in its process, so after a restart it posts once more for every finished Agent still listed, and the floor answers 409 for those that have reported.
- `POST /station-runs/{id}/sink` answers 204 for a visit whose report is still in the queue.
- A cluster agent removes the Agent of a visit that is finished and was created a day or more ago, since the abort that would have removed it was lost.

## Reaping

- The loop reaps once an hour, on the instance that holds the lease, and deletes the events past their retention in the same pass.
- A blob is reaped when nothing names it and it is more than a day old, and no other blob is reaped.
- A file that an assembly line seeds into its runs is named by the assembly line and is kept.
- A blob that a visit has uploaded is not reaped while the visit is open in a run that has not finished. ([validated by keeps note.md uploaded by a visit still open](../../packages/store/src/blobs-reap.test.ts#L133), [validated by reaps note.md once its run was cancelled with the uploading visit left open](../../packages/store/src/blobs-reap.test.ts#L125))
- A blob is named by a start item of any run, by what the report of any visit produced, by the conversation archive of any visit, by a `produced` or `session` record of any visit, by any record as its `storedRef`, by the files of any version of any assembly line, archived versions and a repository's own versions included, and by the upload of a visit that is still open in a run that has not finished. ([validated by keeps a blob a record of kind %s names as storedRef](../../packages/store/src/blobs-reap.test.ts#L57), [validated by reaps note.md once its run was cancelled with the uploading visit left open](../../packages/store/src/blobs-reap.test.ts#L125))
- A blob that a visit uploads with its own token is named by that upload while the visit is open in a run that has not finished, the `produced` record that the sink of an agent visit writes names it for good, and for any other visit its report does.
- The age of a blob counts from the first time its bytes were stored, and storing the same bytes again does not make the blob younger.
- A replica reaps on its first pass with the lease, so every restart reaps at once.

## The replica that runs the loop

- `GET /readyz` answers that the replica can reach the database, so a replica that does not run the loop is ready and answers requests like the one that does.
- `GET /version` says whether the instance that answers runs the loop.
- `GET /metrics` gives `floor_loop_holds_lease` as 1 on the replica that runs the loop and as 0 on any other.
- `GET /metrics` gives `floor_visits_overdue` as the number of open visits past their deadline.
- The loop sweeps every 30 seconds by default, and a sweep or a reap that fails is not tried again before the next one is due.
- A replica that is told to stop waits for the pass in flight and then gives up the lease, so another replica takes the loop over at its next pass.
