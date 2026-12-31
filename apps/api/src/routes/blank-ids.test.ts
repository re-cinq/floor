import { describe, expect, it } from "vitest";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, deps } = setupTestServer();

const SCHEDULE_BODY = { cron: "0 0 * * *", payload: { greeting: "hi" } };
const STATION_BODY = { kind: "service" as const, outcomes: ["success"], needs: [], produces: [] };

const KINDS = [
  { url: "/schedules", body: SCHEDULE_BODY },
  { url: "/stations", body: STATION_BODY },
  { url: "/assembly-lines", body: { entry: "done", exit: "done", args: {}, nodes: [{ id: "done" }], edges: [] } },
  { url: "/agent-definitions", body: { settings: { prompt: "p", image: "img:1", timeoutMinutes: 5 } } },
];

const BLANK_IDS = [
  { named: "empty", id: "" },
  { named: "three spaces", id: "   " },
  { named: "a tab and a newline", id: "\t\n" },
];

const REFUSALS = KINDS.flatMap((kind) => BLANK_IDS.map((blank) => ({ ...kind, ...blank })));

async function listedIds(url: string): Promise<string[]> {
  const response = await injectJson<{ items: { id: string }[] }>(server(), { method: "GET", url, headers: authHeaders() });

  const { result } = response;

  return result.items.map((row) => row.id);
}

async function posted(url: string, payload: object) {
  const response = await injectJson<{ errors?: string[] }>(server(), { method: "POST", url, headers: authHeaders(), payload });

  return { statusCode: response.statusCode, errors: response.result.errors };
}

describe("a POST with a blank id", () => {
  it.each(REFUSALS)("is refused with 400 on $url for an id of $named, and stores nothing", async ({ url, body, id }) => {
    const refused = await posted(url, { id, ...body });

    expect({ ...refused, listed: await listedIds(url) }).toEqual({ statusCode: 400, errors: [expect.stringMatching(/^id: /)], listed: [] });
  });
});

describe("a POST with an id that is not blank", () => {
  it.each(KINDS)("stores the id ' a ' on $url as it was given", async ({ url, body }) => {
    const { statusCode } = await posted(url, { id: " a ", ...body });

    expect({ statusCode, listed: await listedIds(url) }).toEqual({ statusCode: 201, listed: [" a "] });
  });
});

describe("a definition already stored under a blank id", () => {
  it.each([
    { named: "empty", id: "" },
    { named: "two spaces", id: "  " },
  ])("lists the station whose id is $named", async ({ id }) => {
    await deps().definitions.put("station", id, STATION_BODY);

    expect(await listedIds("/stations")).toEqual([id]);
  });

  it("answers the schedule stored under two spaces by its path", async () => {
    await deps().schedules.put("  ", SCHEDULE_BODY);

    const response = await injectJson(server(), { method: "GET", url: "/schedules/%20%20", headers: authHeaders() });

    expect(response).toMatchObject({ statusCode: 200, result: { id: "  ", body: SCHEDULE_BODY } });
  });
});
