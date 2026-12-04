import { describe, expect, it } from "vitest";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server } = setupTestServer();

const SHORT_LINE = { id: "one-step", entry: "work", exit: "end", args: {}, nodes: [{ id: "work" }, { id: "end" }], edges: [{ from: "work", to: "end", on: "success" }] };

async function archiveOneStep(headers: Record<string, string> | undefined) {
  const response = await injectJson(server(), { method: "DELETE", url: "/assembly-lines/one-step", headers });
  const archived = await injectJson(server(), { method: "GET", url: "/assembly-lines/one-step", headers: authHeaders() });

  return { response, archived };
}

describe("DELETE /assembly-lines/:id", () => {
  it("answers 204 and no longer finds the line when its only run is cancelled", async () => {
    await injectJson(server(), { method: "POST", url: "/assembly-lines", headers: authHeaders(), payload: SHORT_LINE });
    const { result } = await injectJson<{ run: { id: string } }>(server(), { method: "POST", url: "/assembly-lines/one-step/start", headers: authHeaders(), payload: { repo: "r", startItems: {} } });
    await injectJson(server(), { method: "POST", url: `/assembly-runs/${result.run.id}/cancel`, headers: authHeaders(), payload: { reason: "not needed" } });

    const { response, archived } = await archiveOneStep(authHeaders());

    expect({ status: response.statusCode, afterwards: archived.statusCode }).toEqual({ status: 204, afterwards: 404 });
  });

  it("answers 204 and keeps the other line findable when only the other line has an open run", async () => {
    await injectJson(server(), { method: "POST", url: "/assembly-lines", headers: authHeaders(), payload: SHORT_LINE });
    await injectJson(server(), { method: "POST", url: "/assembly-lines", headers: authHeaders(), payload: { ...SHORT_LINE, id: "other-step" } });
    await injectJson(server(), { method: "POST", url: "/assembly-lines/other-step/start", headers: authHeaders(), payload: { repo: "r", startItems: {} } });

    const { response, archived } = await archiveOneStep(authHeaders());
    const other = await injectJson(server(), { method: "GET", url: "/assembly-lines/other-step", headers: authHeaders() });

    expect({ status: response.statusCode, afterwards: archived.statusCode, other: other.statusCode }).toEqual({ status: 204, afterwards: 404, other: 200 });
  });

  it("answers 204 for an id the floor never stored and leaves a station of that id findable", async () => {
    const station = { id: "work", kind: "agent", agentDefinition: "reviewer", outcomes: ["success"], needs: [], produces: [] };
    await injectJson(server(), { method: "POST", url: "/stations", headers: authHeaders(), payload: station });

    const unknown = await injectJson(server(), { method: "DELETE", url: "/assembly-lines/never-stored", headers: authHeaders() });
    const sameIdAsStation = await injectJson(server(), { method: "DELETE", url: "/assembly-lines/work", headers: authHeaders() });
    const stationAfterwards = await injectJson(server(), { method: "GET", url: "/stations/work", headers: authHeaders() });

    expect({ unknown: unknown.statusCode, sameIdAsStation: sameIdAsStation.statusCode, station: stationAfterwards.statusCode }).toEqual({ unknown: 204, sameIdAsStation: 204, station: 200 });
  });

  it.each([
    { label: "no bearer token", headers: undefined },
    { label: "a bearer token the floor never issued", headers: { authorization: "Bearer not-a-floor-token" } },
  ])("answers 401 and still finds the line for $label", async ({ headers }) => {
    await injectJson(server(), { method: "POST", url: "/assembly-lines", headers: authHeaders(), payload: SHORT_LINE });

    const { response, archived } = await archiveOneStep(headers);

    expect({ status: response.statusCode, afterwards: archived.statusCode }).toEqual({ status: 401, afterwards: 200 });
  });
});
