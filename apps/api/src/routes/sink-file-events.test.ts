import { describe, expect, it } from "vitest";
import type { LineBody, StationBody } from "@floor/store";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, deps, loop } = setupTestServer();

const LINE: LineBody = {
  entry: "findings",
  exit: "filed",
  args: {},
  nodes: [{ id: "findings", station: "findings" }, { id: "filed" }],
  edges: [{ from: "findings", to: "filed", on: "success" }],
};

const STATION: StationBody = {
  kind: "agent",
  agentDefinition: "reviewer",
  outcomes: ["success"],
  needs: [],
  produces: [{ name: "review_findings", kind: "file", path: "findings.md" }],
};

const REVIEWER = { settings: { model: "claude-sonnet-5", prompt: "Review.", image: "img:1", timeoutMinutes: 20 } };

interface Brief {
  visitId: string;
  token: string;
}

describe("the file events of one visit", () => {
  it.each([
    { position: "200th", others: 199, holds: "review_findings", produced: { review_findings: expect.stringMatching(/^sha256-[0-9a-f]{64}$/) } },
    { position: "201st", others: 200, holds: "nothing", produced: {} },
  ])("produces $holds when the file event of review_findings is the $position", async ({ others, produced }) => {
    const brief = await findingsDispatched();
    await deps().records.append(brief.visitId, [...Array(others).keys()].map((index) => ({ kind: "produced", occurredAt: new Date("2026-01-01T00:00:00Z"), body: { name: `other_${index}`, ref: "sha256-other" } })));

    expect(await reportAfterFindings(brief)).toEqual({ outcome: "success", produced });
  });
});

async function reportAfterFindings(brief: Brief) {
  const { result } = await injectJson<{ hash: string }>(server(), { method: "POST", url: "/blobs", headers: { authorization: `Bearer ${brief.token}` }, payload: Buffer.from("# findings") });

  await post(brief, { kind: "file", event: "produced.review_findings", uploaded: true, sha256: result.hash.slice("sha256-".length) });
  await post(brief, { type: "result", result: "LORE_NODE_RESULT: success", is_error: false, total_cost_usd: 0.1, num_turns: 1 });
  await post(brief, { kind: "lifecycle", phase: "agent", status: "succeeded", exitCode: 0 });
  await loop().pass();

  return (await deps().runs.visit(brief.visitId))!.report;
}

async function findingsDispatched(): Promise<Brief> {
  await deps().definitions.put("line", "findings", LINE);
  await deps().definitions.put("station", "findings", STATION);
  await deps().definitions.put("agent_definition", "reviewer", REVIEWER);
  const { run } = await deps().runs.start({ lineId: "findings", repo: "r", startItems: {} });

  await loop().pass();
  const [visit] = await deps().runs.visits(run.id);
  const response = await injectJson<Brief>(server(), { method: "GET", url: `/station-runs/${visit.id}/brief`, headers: authHeaders() });

  return response.result;
}

async function post(brief: Brief, event: unknown): Promise<void> {
  await injectJson(server(), { method: "POST", url: `/station-runs/${brief.visitId}/sink`, headers: { authorization: `Bearer ${brief.token}` }, payload: { source: { agent: "a" }, event } });
}
