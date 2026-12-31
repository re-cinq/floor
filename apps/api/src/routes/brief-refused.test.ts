import { describe, expect, it } from "vitest";
import type { Problem } from "@re-cinq/floor-contracts";
import { SEARCH_MCP, askDispatched, dispatchedWith } from "../gateway-fixtures.js";
import { fixDispatched } from "../git-fixtures.js";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, deps, loop } = setupTestServer();

const NPM_TOKEN = { name: "NPM_TOKEN", ref: "npm-token" };

function floor() {
  return { deps: deps(), loop: loop() };
}

async function secretsWithNoRepository(): Promise<{ visitId: string; runId: string }> {
  await dispatchedWith(floor(), "github.com/acme/shop", { secrets: [NPM_TOKEN] });
  const { run } = await deps().runs.start({ lineId: "ask", repo: null, startItems: {} });

  await loop().pass();
  const visits = await deps().runs.visits(run.id);

  return { visitId: visits.find((visit) => !visit.report)!.id, runId: run.id };
}

const refusals = [
  {
    refused: "a write git need with no git credential provider",
    open: async () => ({ visitId: await fixDispatched(floor(), "github.com/re-cinq/floor"), runId: "" }),
    reason: () => "this floor has no git credential provider configured, so a git need cannot be granted write access",
  },
  {
    refused: "the secret NPM_TOKEN on a run with no repository",
    open: secretsWithNoRepository,
    reason: (runId: string) => `the agent definition names the secret "NPM_TOKEN", and run "${runId}" has no repository whose Secret it could be read from`,
  },
  {
    refused: "a gateway token with no signing key",
    open: () => askDispatched(floor(), "github.com/acme/widgets", [SEARCH_MCP]),
    reason: () => `MCP server "search" asks for a gateway token, and this floor has no key to sign one with: set FLOOR_GATEWAY_SIGNING_KEY`,
  },
];

describe("GET /station-runs/:id/brief, for a visit the floor cannot brief", () => {
  it.each(refusals)("returns 422 with the reason for $refused", async ({ open, reason }) => {
    const { visitId, runId } = await open();

    const response = await injectJson<Problem>(server(), { method: "GET", url: `/station-runs/${visitId}/brief`, headers: authHeaders() });

    expect({ statusCode: response.statusCode, status: response.result.status, detail: response.result.detail }).toEqual({ statusCode: 422, status: 422, detail: reason(runId) });
  });
});
