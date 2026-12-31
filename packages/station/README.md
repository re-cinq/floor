# @re-cinq/floor-station

The service station SDK of [floor](https://github.com/re-cinq/floor). A service station is one function, and this package is everything around it.

```
npm install @re-cinq/floor-station
```

```ts
import { defineStation } from "@re-cinq/floor-station";

defineStation("close-issue", async (brief, tools) => {
  const spec = await tools.read("spec");
  await issues.close(brief.needs.issue, spec.toString());
  await tools.produce("summary", `closed ${brief.needs.issue}`);

  return { outcome: "success", produced: { closed_by: "close-issue" } };
});
```

Run it with `FLOOR_API_URL` and `FLOOR_SERVICE_TOKEN` set.

## Where this fits

This is not one of floor's processes. It is what somebody else's process imports to become a station. A service worker built with it runs wherever its author likes, in another repository or another cluster. It needs only a way out to the floor's HTTP API and a service token. Floor never calls it. It claims its own work from the queue by the tag `station:<name>`.

Every provider-shaped job is one of these. lore's GitHub workers are written with this, which is why [the map](https://github.com/re-cinq/floor/blob/main/README.md) has nothing GitHub-shaped inside floor.

## What it does for the function

| | |
|---|---|
| claims | The dispatches tagged `station:<name>`, and only those |
| renews | Each claimed event, every minute until it is settled, so a handler may work longer than five minutes. A batch is renewed whole, and an event that another worker took while it waited is skipped. A claim lost to another worker is told to `onError`. Renewing stops at the deadline of the visit in hand |
| the brief | `visitId`, `runId`, `lineId`, `nodeId`, `iteration`, and each need by name: a value as its text, a file as an address, a repo as `url@ref`. Key what must survive a retried visit on `runId`. Add `nodeId` when the state belongs to one node of the assembly line and not to the whole run |
| `tools.read(need)` | The bytes of a file need |
| `tools.produce(name, bytes)` | Stores a file with the floor and names it in the report |
| `tools.modelCall(call)` | Records a model call, so the floor's costs count it |
| `tools.start(lineId, starting)` | Starts a run of another line as this visit, or joins the one open on its subject. The floor remembers the new run as started the way this visit's run was |
| `tools.signal` | Aborted when the visit's deadline passes |
| the report | What the function returns, posted once however often it is sent |
| a function that throws | The visit is `failed`, with what it threw as the error |
| the floor refuses the report with `400` | The dispatch fails for good, with the problem's detail, and is not retried, since the same report would be refused again |
| the floor out of reach | The dispatch is handed back to the queue, to be tried again, as is any error other than a `400` |

A station built with an older version of this package does not renew, so the floor may hand its event to another worker after five minutes.

When a visit ends the floor posts `station_run.abort` to the worker that claimed it. A service holds nothing between visits, so the SDK acks it and does nothing else.

## What is here

- `station.ts` has `defineStation` and the loop: claim, work, ack, rest only after finding nothing.
- `visit.ts` works one visit, from brief to report.
- `renewal.ts` keeps a claim renewed.
- `floor.ts` is the floor over HTTP. The service token claims, renews and acks. Everything about one visit goes under that visit's own token, which came with its brief.

## Testing

`station.test.ts` here covers what needs no floor. The rest is tested against a real one, in `apps/api/src/station-sdk.test.ts`: a real HTTP server on a real port, real Postgres, and the floor's own loop.
