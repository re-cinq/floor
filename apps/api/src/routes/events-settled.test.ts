import { describe, expect, it } from "vitest";
import { EventStore } from "@floor/store";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, pool } = setupTestServer();
const AN_HOUR_AGO = new Date("2025-12-31T23:00:00Z");

async function settledDispatch(settle: (events: EventStore, id: string) => Promise<unknown>): Promise<string> {
  const events = new EventStore({ connection: pool(), now: () => AN_HOUR_AGO });
  const { id } = await events.enqueue({ name: "station_run.dispatch", payload: { visitId: "v1" } });

  await settle(events, id);

  return id;
}

function readEvent(id: string) {
  return injectJson(server(), { method: "GET", url: `/events/${id}`, headers: authHeaders() });
}

describe("a service token naming no worker settling a settled event", () => {
  const states = [
    { state: "dead", settle: (events: EventStore, id: string) => events.deadLetter(id, "no station takes kind:agent") },
    { state: "acked", settle: (events: EventStore, id: string) => events.ack(id) },
    { state: "dropped", settle: (events: EventStore) => events.dropByName("station_run.dispatch") },
  ];
  const calls = [
    { call: "ack", settled: "an ack", payload: undefined },
    { call: "fail", settled: "a fail", payload: { error: "agent pod crashed", permanent: false } },
    { call: "fail", settled: "a permanent fail", payload: { error: "agent pod crashed", permanent: true } },
  ];

  it.each(states.flatMap((state) => calls.map((call) => ({ ...state, ...call }))))("answers 204 to $settled of an event $state since 23:00 and leaves it as it was", async ({ settle, call, payload }) => {
    const id = await settledDispatch(settle);
    const before = await readEvent(id);

    const response = await injectJson(server(), { method: "POST", url: `/events/${id}/${call}`, headers: authHeaders(), payload });
    const after = await readEvent(id);

    expect({ statusCode: response.statusCode, event: after.result }).toEqual({ statusCode: 204, event: before.result });
  });
});
