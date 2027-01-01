import { describe, expect, it } from "vitest";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";
import { createClusterHeaders } from "../test-fixtures.js";

const { server, deps } = setupTestServer();
const calls = [
  { call: "ack", settled: "an ack", payload: undefined },
  { call: "fail", settled: "a fail", payload: { error: "boom", permanent: false } },
  { call: "fail", settled: "a permanent fail", payload: { error: "boom", permanent: true } },
];

describe("settling an event the floor does not have", () => {
  const callers = [
    { caller: "the token of cluster east", credentials: () => createClusterHeaders(server(), "east") },
    { caller: "the service token", credentials: async () => authHeaders() },
  ];

  it.each(callers.flatMap((caller) => calls.map((call) => ({ ...caller, ...call }))))("answers 204 to $settled of event 999999999 with $caller", async ({ credentials, call, payload }) => {
    const headers = await credentials();

    const response = await injectJson(server(), { method: "POST", url: `/events/999999999/${call}`, headers, payload });

    expect(response.statusCode).toBe(204);
  });
});

describe("the token of cluster east settling a dispatch it does not hold", () => {
  const histories = [
    { history: "cluster west claimed", claim: async () => claimAs(await createClusterHeaders(server(), "west")) },
    { history: "no worker claimed", claim: async () => undefined },
  ];

  it.each(histories.flatMap((history) => calls.map((call) => ({ ...history, ...call }))))("answers 403 to $settled of a dispatch $history and leaves it as it was", async ({ claim, call, payload }) => {
    const { id } = await deps().events.enqueue({ name: "station_run.dispatch", payload: { visitId: "v1" } });
    await claim();
    const before = await deps().events.get(id);

    const response = await injectJson(server(), { method: "POST", url: `/events/${id}/${call}`, headers: await createClusterHeaders(server(), "east"), payload });

    expect({ statusCode: response.statusCode, event: await deps().events.get(id) }).toEqual({ statusCode: 403, event: before });
  });
});

function claimAs(headers: Record<string, string>) {
  return injectJson(server(), { method: "POST", url: "/events/claim", headers, payload: { tags: [], limit: 1 } });
}
