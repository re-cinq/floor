import { beforeEach, describe, expect, it } from "vitest";
import type { VisitBrief } from "@re-cinq/floor-contracts";
import { SEARCH_MCP } from "../gateway-fixtures.js";
import { loadGatewayKeys } from "../gateway-keys.js";
import { ed25519TestKey, partsOf } from "../gateway-test-keys.js";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";
import { JUDGE_LINE, judgeStation } from "./sink-fixtures.js";

const START = new Date("2026-01-01T00:00:00Z");
const START_SECONDS = 1_767_225_600;
const MS_PER_MINUTE = 60_000;
const SECONDS_PER_HOUR = 3600;
const gatewayKeys = loadGatewayKeys({ FLOOR_GATEWAY_SIGNING_KEY: ed25519TestKey().pem });
let clock = START;

const floor = setupTestServer({ gatewayKeys, baseUrl: "https://floor.example.com" }, () => clock);
const { deps } = floor;

const FALLBACK = { modelFallback: "gemini-3.1-flash-lite" };
const AGENT_FAILED = { kind: "lifecycle", phase: "agent", status: "failed", exitCode: 1 };
const AGENT_SUCCEEDED = { kind: "lifecycle", phase: "agent", status: "succeeded", exitCode: 0 };

beforeEach(() => {
  clock = START;
});

async function briefAsked(visitId: string, headers = authHeaders()) {
  return injectJson<VisitBrief>(floor.server(), { method: "GET", url: `/station-runs/${visitId}/brief`, headers });
}

async function briefed(timeoutMinutes: number, fallback: { modelFallback?: string } = {}) {
  const { definitions, runs } = deps();
  const settings = { model: "claude-sonnet-5", ...fallback, prompt: "Judge it.", image: "img:1", timeoutMinutes, config: { mcp_servers: [SEARCH_MCP] } };

  await Promise.all([definitions.put("line", "judge", JUDGE_LINE), definitions.put("station", "judge", judgeStation("judge-agent")), definitions.put("agent_definition", "judge-agent", { settings })]);
  const { run } = await runs.start({ lineId: "judge", repo: "github.com/acme/widgets", startItems: {} });

  await floor.loop().pass();
  const [visit] = await runs.visits(run.id);
  const { statusCode, result } = await briefAsked(visit!.id);

  return { statusCode, brief: result };
}

async function briefedAgainAt(minutes: number, visitId: string) {
  clock = new Date(START.getTime() + minutes * MS_PER_MINUTE);

  return briefAsked(visitId);
}

async function postedAt(minutes: number, brief: VisitBrief, event: object) {
  clock = new Date(START.getTime() + minutes * MS_PER_MINUTE);

  return injectJson(floor.server(), { method: "POST", url: `/station-runs/${brief.visitId}/sink`, headers: { authorization: `Bearer ${brief.token}` }, payload: { source: { agent: "judge-agent" }, event } });
}

function gatewayExpiry(brief: VisitBrief): unknown {
  return partsOf(brief.serverTokens!.search!).claims.exp;
}

describe("the tokens of a brief whose agent names a model fallback", () => {
  it("answers 204 to the end posted at 01:35 with the brief's token after a fallback at 00:45 moved the deadline to 01:45", async () => {
    const { brief } = await briefed(60, FALLBACK);

    await postedAt(45, brief, AGENT_FAILED);
    const lateEnd = await postedAt(95, brief, AGENT_SUCCEEDED);

    expect(lateEnd.statusCode).toBe(204);
  });

  it("gives a gateway token expiring at 02:30, the 01:30 deadline plus 60 timeoutMinutes", async () => {
    const { brief } = await briefed(60, FALLBACK);

    expect(gatewayExpiry(brief)).toBe(START_SECONDS + 2.5 * SECONDS_PER_HOUR);
  });

  it("answers the brief with a gateway token expiring 24 hours from now when a 15:30 deadline plus 900 timeoutMinutes would pass it", async () => {
    const { statusCode, brief } = await briefed(900, FALLBACK);

    expect({ statusCode, exp: gatewayExpiry(brief) }).toEqual({ statusCode: 200, exp: START_SECONDS + 24 * SECONDS_PER_HOUR });
  });

  it("says 90 deadlineMinutes for 60 timeoutMinutes, leaving the fallback's time out", async () => {
    const { brief } = await briefed(60, FALLBACK);

    expect(brief.deadlineMinutes).toBe(90);
  });

  it.each([
    { time: "02:30", minutes: 150, statusCode: 200 },
    { time: "02:31", minutes: 151, statusCode: 401 },
  ])("answers $statusCode to the visit token at $time, the 01:30 deadline plus 60 timeoutMinutes ending at 02:30", async ({ minutes, statusCode }) => {
    const { brief } = await briefed(60, FALLBACK);

    clock = new Date(START.getTime() + minutes * MS_PER_MINUTE);
    const response = await injectJson(floor.server(), { method: "GET", url: `/station-runs/${brief.visitId}/records?kind=turn`, headers: { authorization: `Bearer ${brief.token}` } });

    expect(response.statusCode).toBe(statusCode);
  });

  it("refuses the brief with 422 when 1440 timeoutMinutes put the visit's own deadline 24:30 away", async () => {
    const { statusCode, brief } = await briefed(1440, FALLBACK);

    expect({ statusCode, ...brief }).toMatchObject({ statusCode: 422, detail: "a gateway token cannot be signed for a visit whose deadline is more than 24 hours away" });
  });

  it("answers 204 to an end posted at 25:00 with the brief's token after a fallback at 15:00, past the gateway token's 24 hours", async () => {
    const { brief } = await briefed(900, FALLBACK);

    await postedAt(900, brief, AGENT_FAILED);
    const lateEnd = await postedAt(1500, brief, AGENT_SUCCEEDED);

    expect(lateEnd.statusCode).toBe(204);
  });
});

describe("the tokens of a brief whose agent names no model fallback", () => {
  it.each([
    { time: "01:30", minutes: 90, statusCode: 204 },
    { time: "01:31", minutes: 91, statusCode: 401 },
  ])("answers $statusCode to an end posted at $time with the brief's token, the deadline being 01:30", async ({ minutes, statusCode }) => {
    const { brief } = await briefed(60);
    const end = await postedAt(minutes, brief, AGENT_SUCCEEDED);

    expect(end.statusCode).toBe(statusCode);
  });

  it("gives a gateway token expiring at the 01:30 deadline", async () => {
    const { brief } = await briefed(60);

    expect(gatewayExpiry(brief)).toBe(START_SECONDS + 1.5 * SECONDS_PER_HOUR);
  });

  it("signs a fresh gateway token, issued at 00:10, when the brief is asked for again at 00:10", async () => {
    const { brief } = await briefed(60);
    const { result } = await briefedAgainAt(10, brief.visitId);

    expect(partsOf(result.serverTokens!.search!).claims).toMatchObject({ iat: START_SECONDS + 600, exp: START_SECONDS + 1.5 * SECONDS_PER_HOUR });
  });

  it("refuses the brief with 422 when it is asked for at 01:31, after the 01:30 deadline", async () => {
    const { brief } = await briefed(60);
    const { statusCode, result } = await briefedAgainAt(91, brief.visitId);

    expect({ statusCode, ...result }).toMatchObject({ statusCode: 422, detail: "a gateway token cannot be signed for a visit whose deadline has passed" });
  });
});

describe("the visit token of a brief whose visit has no deadline", () => {
  it.each([
    { minutes: 60, statusCode: 200 },
    { minutes: 61, statusCode: 401 },
  ])("is answered $statusCode $minutes minutes after the brief", async ({ minutes, statusCode }) => {
    const { brief } = await briefed(60);

    await floor.pool().query("update station_runs set deadline = null where station_run_id = $1", [brief.visitId]);
    const { result } = await briefAsked(brief.visitId);

    clock = new Date(START.getTime() + minutes * MS_PER_MINUTE);
    const response = await briefAsked(brief.visitId, { authorization: `Bearer ${result.token}` });

    expect(response.statusCode).toBe(statusCode);
  });
});
