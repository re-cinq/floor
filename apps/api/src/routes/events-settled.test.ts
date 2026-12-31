import { describe, expect, it } from "vitest";
import { EventStore } from "@floor/store";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, pool } = setupTestServer();
const AN_HOUR_AGO = new Date("2025-12-31T23:00:00Z");

async function deadDispatch(): Promise<string> {
  const events = new EventStore({ connection: pool(), now: () => AN_HOUR_AGO });
  const { id } = await events.enqueue({ name: "station_run.dispatch", payload: { visitId: "v1" } });

  await events.deadLetter(id, "no station takes kind:agent");

  return id;
}

function readEvent(id: string) {
  return injectJson(server(), { method: "GET", url: `/events/${id}`, headers: authHeaders() });
}

describe("a service token naming no worker settling a dead event", () => {
  it.each([
    { call: "ack", settled: "an ack", payload: undefined },
    { call: "fail", settled: "a fail", payload: { error: "agent pod crashed", permanent: false } },
    { call: "fail", settled: "a permanent fail", payload: { error: "agent pod crashed", permanent: true } },
  ])("answers 204 to $settled of an event dead since 23:00 and leaves it as it was", async ({ call, payload }) => {
    const id = await deadDispatch();
    const before = await readEvent(id);

    const response = await injectJson(server(), { method: "POST", url: `/events/${id}/${call}`, headers: authHeaders(), payload });
    const after = await readEvent(id);

    expect({ statusCode: response.statusCode, event: after.result }).toEqual({ statusCode: 204, event: before.result });
  });
});
