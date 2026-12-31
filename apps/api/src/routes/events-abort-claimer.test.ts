import { describe, expect, it } from "vitest";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";
import { createClusterHeaders } from "../test-fixtures.js";
import { JUDGE_LINE, judgeStation } from "./sink-fixtures.js";

const { server, deps } = setupTestServer();

interface Claimed {
  id: string;
}

describe("station_run.abort of a visit claimed through the API", () => {
  it("carries cluster:east after a report when a service token named east in x-floor-cluster", async () => {
    const { runId, visitId } = await openVisit();
    await claim({ ...authHeaders(), "x-floor-cluster": "east" });

    await deps().runs.report(visitId, { outcome: "success" });

    expect(await abortTags(runId)).toEqual([["kind:agent", "cluster:east"]]);
  });

  it("carries cluster:east after a cancel when a service token named east in x-floor-cluster", async () => {
    const { runId } = await openVisit();
    await claim({ ...authHeaders(), "x-floor-cluster": "east" });

    await server().inject({ method: "POST", url: `/assembly-runs/${runId}/cancel`, headers: authHeaders(), payload: { reason: "no longer needed" } });

    expect(await abortTags(runId)).toEqual([["kind:agent", "cluster:east"]]);
  });

  it("carries cluster:east after a report when east claimed with its cluster token", async () => {
    const { runId, visitId } = await openVisit();
    await claim(await createClusterHeaders(server(), "east"));

    await deps().runs.report(visitId, { outcome: "success" });

    expect(await abortTags(runId)).toEqual([["kind:agent", "cluster:east"]]);
  });

  it("answers 204 to west's claim and hands east the abort of the dispatch east claimed", async () => {
    const { visitId } = await openVisit();
    const east = await createClusterHeaders(server(), "east");
    const west = await createClusterHeaders(server(), "west");
    await claim(east);
    await deps().runs.report(visitId, { outcome: "success" });

    const westClaim = await claim(west, "cluster:west");
    const eastClaim = await claim(east, "cluster:east");

    expect({ west: westClaim.statusCode, east: eastClaim.statusCode }).toEqual({ west: 204, east: 200 });
  });

  it("carries only kind:agent when the worker w1 claimed and named no cluster", async () => {
    const { runId, visitId } = await openVisit();
    await claim({ ...authHeaders(), "x-worker-id": "w1" });

    await deps().runs.report(visitId, { outcome: "success" });

    expect(await abortTags(runId)).toEqual([["kind:agent"]]);
  });

  it("acks a dispatch claimed with a service token naming east and no x-worker-id", async () => {
    await openVisit();
    const dispatchId = await claimedId({ ...authHeaders(), "x-floor-cluster": "east" });

    await server().inject({ method: "POST", url: `/events/${dispatchId}/ack`, headers: authHeaders() });

    expect(await deps().events.get(dispatchId)).toMatchObject({ ackedAt: expect.any(Date) });
  });

  it("renews the claim of the worker w1 that claimed naming east", async () => {
    await openVisit();
    const headers = { ...authHeaders(), "x-worker-id": "w1", "x-floor-cluster": "east" };
    const dispatchId = await claimedId(headers);

    const { statusCode } = await server().inject({ method: "POST", url: `/events/${dispatchId}/renew`, headers });

    expect(statusCode).toBe(204);
  });
});

async function openVisit(): Promise<{ runId: string; visitId: string }> {
  const { definitions, runs } = deps();

  await definitions.put("agent_definition", "judge-agent", { settings: { model: "claude-x", prompt: "p", image: "img:1", timeoutMinutes: 20 } });
  await definitions.put("station", "judge", judgeStation("judge-agent"));
  await definitions.put("line", "judge", JUDGE_LINE);
  const { run } = await runs.start({ lineId: "judge", repo: "r", startItems: {} });
  const { visit } = await runs.openVisit(run.id, "judge", 1);

  return { runId: run.id, visitId: visit.id };
}

function claim(headers: Record<string, string>, ownTag = "cluster:east") {
  return injectJson<Claimed[]>(server(), { method: "POST", url: "/events/claim", headers, payload: { tags: ["kind:agent", ownTag], limit: 1 } });
}

async function claimedId(headers: Record<string, string>): Promise<string> {
  const { result } = await claim(headers);
  const [dispatch] = result;

  return dispatch!.id;
}

async function abortTags(runId: string): Promise<string[][]> {
  const runEvents = await deps().events.listByRun(runId);

  return runEvents.filter((event) => event.name === "station_run.abort").map((event) => event.tags);
}
