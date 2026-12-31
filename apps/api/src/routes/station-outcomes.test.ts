import { describe, expect, it } from "vitest";
import type { StationBody } from "@floor/store";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";
import { WORK_LINE } from "../test-fixtures.js";

const { server, deps, loop } = setupTestServer();

const MUTE: StationBody = { kind: "service", outcomes: [], needs: [], produces: [] };

async function refusedAndStored(method: "POST" | "PUT", url: string, payload: object) {
  const refused = await injectJson<{ detail?: string; errors?: string[] }>(server(), { method, url, headers: authHeaders(), payload });
  const stored = await injectJson(server(), { method: "GET", url: "/stations/mute", headers: authHeaders() });

  return { statusCode: refused.statusCode, result: refused.result, stored: stored.statusCode };
}

describe("a station with outcomes []", () => {
  it.each([
    { method: "POST" as const, url: "/stations", payload: { id: "mute", ...MUTE } },
    { method: "PUT" as const, url: "/stations/mute", payload: MUTE },
  ])("is refused on $method with 400, naming outcomes, and stores nothing", async ({ method, url, payload }) => {
    expect(await refusedAndStored(method, url, payload)).toMatchObject({
      statusCode: 400,
      result: { detail: 'invalid station "mute" body', errors: [expect.stringMatching(/^outcomes: /)] },
      stored: 404,
    });
  });

  it("is still read, and its visit opened, when the version is already stored", async () => {
    await deps().definitions.put("station", "work", MUTE);
    await deps().definitions.put("line", "line", WORK_LINE);
    const { run } = await deps().runs.start({ lineId: "line", repo: "r", startItems: {} });

    await loop().pass();
    const read = await injectJson<{ body: StationBody }>(server(), { method: "GET", url: "/stations/work", headers: authHeaders() });
    const visits = await deps().runs.visits(run.id);
    const { body } = read.result;

    expect({ statusCode: read.statusCode, outcomes: body.outcomes, opened: visits.map((visit) => visit.nodeId) }).toEqual({ statusCode: 200, outcomes: [], opened: ["work"] });
  });
});
