import { describe, expect, it } from "vitest";
import { askDispatched } from "../gateway-fixtures.js";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, deps, loop } = setupTestServer();

async function askBrief(visitId: string, headers: Record<string, string>) {
  const response = await injectJson(server(), { method: "GET", url: `/station-runs/${visitId}/brief`, headers });

  return { status: response.statusCode, body: response.result };
}

describe("GET /station-runs/:id/brief, refusals whatever the run's state", () => {
  it('returns 401 for the bearer "made-up", handing out no brief', async () => {
    const { visitId } = await askDispatched({ deps: deps(), loop: loop() }, "r", []);

    expect(await askBrief(visitId, { authorization: "Bearer made-up" })).toEqual({
      status: 401,
      body: { type: "about:blank", title: "Unauthorized", status: 401, detail: "missing or invalid bearer token" },
    });
  });

  it("returns 403 for one visit's token asking for another visit's brief", async () => {
    const floor = { deps: deps(), loop: loop() };
    const own = await askDispatched(floor, "r", []);
    const other = await askDispatched(floor, "s", []);
    const { result: ownBrief } = await injectJson<{ token: string }>(server(), { method: "GET", url: `/station-runs/${own.visitId}/brief`, headers: authHeaders() });
    const { token } = ownBrief;

    expect(await askBrief(other.visitId, { authorization: `Bearer ${token}` })).toEqual({
      status: 403,
      body: { type: "about:blank", title: "Forbidden", status: 403, detail: "a visit token may only touch its own visit" },
    });
  });

  it('returns 404 for the id "not-a-uuid", which names nothing at its path', async () => {
    expect(await askBrief("not-a-uuid", authHeaders())).toEqual({
      status: 404,
      body: { type: "about:blank", title: "Not Found", status: 404, detail: "nothing is at /station-runs/not-a-uuid/brief" },
    });
  });
});
