import { describe, expect, it } from "vitest";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server } = setupTestServer();

const UNEXPANDED_URL_CONFIG = { mcp_servers: [{ name: "lore", transport: "http", url: "${LORE_MCP_URL}" }] };
const SETTINGS = { prompt: "p", image: "img:1", timeoutMinutes: 5, config: UNEXPANDED_URL_CONFIG };
const REFUSED_PLAN_AGENT = {
  statusCode: 400,
  result: { detail: 'invalid agent_definition "plan-agent" body', errors: ["settings.config.mcp_servers.0.url: Invalid URL"] },
  stored: 404,
};

interface Refusal {
  detail?: string;
  errors?: string[];
}

async function refusedAndStored(method: "POST" | "PUT", url: string, payload: object) {
  const refused = await injectJson<Refusal>(server(), { method, url, headers: authHeaders(), payload });
  const stored = await injectJson(server(), { method: "GET", url: "/agent-definitions/plan-agent", headers: authHeaders() });

  return { statusCode: refused.statusCode, result: refused.result, stored: stored.statusCode };
}

describe("an agent definition with an unexpanded ${LORE_MCP_URL} url", () => {
  it("is refused on POST, naming agent definition plan-agent, and stores nothing", async () => {
    expect(await refusedAndStored("POST", "/agent-definitions", { id: "plan-agent", settings: SETTINGS })).toMatchObject(REFUSED_PLAN_AGENT);
  });

  it("is refused on PUT, naming agent definition plan-agent, and stores nothing", async () => {
    expect(await refusedAndStored("PUT", "/agent-definitions/plan-agent", { settings: SETTINGS })).toMatchObject(REFUSED_PLAN_AGENT);
  });

  it("is refused without naming the definition when the id 5 is not a string", async () => {
    const refused = await injectJson<Refusal>(server(), { method: "POST", url: "/agent-definitions", headers: authHeaders(), payload: { id: 5, settings: SETTINGS } });

    expect(refused).toMatchObject({ statusCode: 400, result: { detail: "invalid agent_definition body", errors: ["id: Invalid input: expected string, received number", "settings.config.mcp_servers.0.url: Invalid URL"] } });
  });
});
