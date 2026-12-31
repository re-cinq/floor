# @re-cinq/floor-client

The floor over HTTP and its live socket, typed. It has every route a floor serves, and a watch that replays an assembly run from a cursor and reconnects without losing a frame.

```ts
import { createFloorClient, serviceToken } from "@re-cinq/floor-client";

const floor = createFloorClient({ url: "https://floor.example.com", token: serviceToken(process.env.FLOOR_SERVICE_TOKEN!) });

const { run } = await floor.lines.start("code-review", {
  repo: "github.com/re-cinq/lore",
  startItems: { pr_url: { kind: "value", ref: "https://github.com/re-cinq/lore/pull/412", by: "me" } },
});

for await (const frame of floor.runs.watch(run.id)) {
  if (frame.type === "run_settled") break;
}
```

`floor.lines.forRepo("github.com/acme/widgets")` has `put`, `get`, `versions` and `archive` for that repository's own version of a line. A start for the repository runs that version when it has one and the floor-wide one otherwise. A run on a repository's version carries `lineScope`, the repository's name.

`repo` is left out for an assembly line with no `git` argument. The run then has none, and `run.repo` is `null`. `floor.runs.list({ withoutRepo: true })` lists those runs.

## Where this fits

Anything outside a floor reaches it through this package. [`apps/cluster-agent`](../../apps/cluster-agent/README.md), [`@re-cinq/floor-station`](../station/README.md), [`@re-cinq/floor-pipeline`](../pipeline/README.md), the lore converter and lore itself all use it.

It links no part of the floor's own storage. It links only [`@re-cinq/floor-contracts`](../contracts/README.md), for the shapes, so a floor's database cannot be reached through it even by accident.

See [the map](../../README.md).

## What it decides for you

### Two tokens that cannot be swapped

`ServiceToken` and `VisitToken` are branded, so one cannot be passed for the other.

`createVisitClient` binds the visit id at construction and takes one in no method, so a caller cannot address another visit. The floor refuses that with a 403. Here it does not compile.

The same client has no `events.post`. It has `report()`, which fills in the event's name, its visit and its dedupe key, because none of those are the caller's to choose.

### A claim is renewed by its worker

A claim goes stale five minutes after it was made or last renewed. `events.renew(eventId, workerId)` answers `true` when renewed and `false` when that worker does not hold the claim, and throws on anything else. Pass the same `workerId` to `claim`, `ack`, `fail` and `deadLetter`, and a worker that lost its claim changes nothing. It is optional there.

### A status with meaning is in the return type

Absence is `null`, and an empty queue is `[]`. Where a refusal is a real decision it is a named union:

```ts
const outcome = await floor.stationRuns.brief(visitId);

if (outcome.kind === "reported") return ack(event);      // 409: already done, run nothing
if (outcome.kind === "absent") return deadLetter(event); // 404: asking again will never find it
```

Before this package, a station read both as `null` and could not tell them apart. The cluster agent threw on both and retried a settled visit until the event died.

A visit client's `failEnded(reason)` is the same kind of answer. A worker that saw a visit's agent end with no report fails the visit through its sink, with the visit's own token. It answers `"failed"` when the floor took it, `"settled"` for a 409 or a 404 (a visit that reported after all, or is gone), and `"refused"` for a 401 or a 403 (a token past the visit's deadline). The worker asks again about none of them.

Everything else a floor refuses throws a `FloorProblem` carrying the RFC 9457 body: `status`, `title`, `detail`, and the per-field `errors` a 400 lists. Its message ends with the detail and then those errors joined by `; `, so a refusal reads whole in a log.

### A filter the floor would 400 on does not compile

`runs.list`, `events.feed` and `costs.summary` each need at least one filter, and the types say so.

### No runtime validation

The client casts, in one place. The rule is to validate across a trust boundary you do not own and annotate across one you do. `apps/api` validates what a git credential provider answers, because that is somebody else's service. The floor's own handlers are annotated with these same types, so drift is a compile error on the server and never a throw in someone else's pod.

One exception: `events.claim` throws unless the answer is a list of events, each with a string `id` and `name`. A proxy or gateway in front of the floor can answer a claim 200 with its own JSON page, and a worker's loop must count that as a failed claim rather than crash on it.

## The live socket

`runs.watch(runId, options)` is an async iterable. It replays the run's journal from `after`, emits `caught_up`, then follows it live.

A dropped watch reconnects by itself. Every frame but `unsupported` carries the `seq` to return with, so the watch reopens from the last seq it handed out and misses nothing.

It does not reconnect after a refusal: a bad cursor, a missing token, no such run, or too many viewers. The last one is deliberate. Sixteen viewers is a capacity signal, and a client that retried it silently would hammer a run that is already busy.

There is no idle timeout, on purpose. A caught-up quiet run says nothing for minutes. The floor's own ping already finds a dead viewer, and a client-side timer would only reconnect healthy watches.

An assembly run reopened by a start by hand goes on past its `run_settled`. `run_reopened` follows it, and the watch ends only at the settling the journal ends on.

One caveat for a relay: `visit_opened`, `visit_claimed`, `visit_gave_up` and `visit_reported` carry the whole visit, `agentSettings` included, which holds the model, the prompt and the image. Filter those before they reach a browser.

`runs.watchFloor(options)` follows the whole floor instead of one run. It emits `run_started` and `run_changed`, each with a run's id and nothing else. It has no cursor. The floor opens every connection with `resync`, which means "read your list again", so a watch that drops reconnects with nothing to remember. It is refused without the service token and reconnects after everything else.

## Testing against it

Both seams are injectable and neither needs a server: `fetchFn` for HTTP, `socketFn` for the live socket. With `backoffMs: () => 0`, the whole reconnect table can be unit-tested in milliseconds. See `live.test.ts`.
