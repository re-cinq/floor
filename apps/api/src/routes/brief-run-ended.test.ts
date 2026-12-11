import { describe, expect, it } from "vitest";
import { WORKER_EVENT_NAMES } from "@re-cinq/floor-assembly-lines";
import { askDispatched } from "../gateway-fixtures.js";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, deps, loop, pool } = setupTestServer();

async function openAgentVisit(): Promise<{ runId: string; visitId: string }> {
  return askDispatched({ deps: deps(), loop: loop() }, "r", []);
}

async function briefOf(visitId: string, headers: Record<string, string> = authHeaders()): Promise<{ status: number; body: unknown }> {
  const response = await injectJson(server(), { method: "GET", url: `/station-runs/${visitId}/brief`, headers });

  return { status: response.statusCode, body: response.result };
}

function runEnded({ runId, visitId }: { runId: string; visitId: string }): { status: number; body: unknown } {
  return {
    status: 409,
    body: { type: "about:blank", title: "Conflict", status: 409, detail: `run "${runId}" has ended, so station run "${visitId}" is not dispatched` },
  };
}

async function claimEvents(tags: string[]): Promise<{ name: string; visitId: string }[]> {
  const claimed = await deps().events.claim({ names: WORKER_EVENT_NAMES, tags, limit: 10, claimedBy: "worker" });

  return claimed.map((event) => ({ name: event.name, visitId: (event.payload as { visitId: string }).visitId }));
}

const endings = [
  { ending: "was cancelled", end: (runId: string) => deps().runs.cancel(runId, "no longer needed") },
  { ending: "failed", end: (runId: string) => deps().runs.fail(runId, "the line is gone") },
];

describe("GET /station-runs/:id/brief, for a visit whose run has ended", () => {
  it.each(endings)("returns 409 for an open visit whose run $ending, minting no token", async ({ end }) => {
    const { runId, visitId } = await openAgentVisit();

    await end(runId);

    expect(await briefOf(visitId)).toEqual(runEnded({ runId, visitId }));
  });

  it("returns 409 to the visit's own token once its run was cancelled", async () => {
    const { runId, visitId } = await openAgentVisit();
    const { result: { token } } = await injectJson<{ token: string }>(server(), { method: "GET", url: `/station-runs/${visitId}/brief`, headers: authHeaders() });

    await deps().runs.cancel(runId, "no longer needed");

    expect(await briefOf(visitId, { authorization: `Bearer ${token}` })).toEqual(runEnded({ runId, visitId }));
  });

  it("returns 409 for the brief of a dispatch claimed before the cancel, failed back and claimed again", async () => {
    const { runId, visitId } = await openAgentVisit();
    const [dispatch] = (await deps().events.listByRun(runId)).filter((event) => event.name === "station_run.dispatch");

    await claimEvents(dispatch!.tags);
    await deps().runs.cancel(runId, "no longer needed");
    await deps().events.fail(dispatch!.id, "the pod did not start");
    await pool().query("update events set not_before = $1 where id = $2", [new Date(0), dispatch!.id]);

    expect({ handedOutAgain: await claimEvents(dispatch!.tags), brief: await briefOf(visitId) }).toEqual({
      handedOutAgain: [
        { name: "station_run.dispatch", visitId },
        { name: "station_run.abort", visitId },
      ],
      brief: runEnded({ runId, visitId }),
    });
  });

  it("returns 409 saying the visit is already done for a reported visit, though its run has ended too", async () => {
    const { runId, visitId } = await openAgentVisit();

    await deps().runs.report(visitId, { outcome: "success" });
    await loop().pass();

    expect({ runEnded: Boolean((await deps().runs.get(runId))?.finishedAt), brief: await briefOf(visitId) }).toEqual({
      runEnded: true,
      brief: { status: 409, body: { type: "about:blank", title: "Conflict", status: 409, detail: `station run "${visitId}" is already done` } },
    });
  });

  it("returns 200 for the visit a start by hand opened on a cancelled run, which runs again", async () => {
    const { runId } = await openAgentVisit();

    await deps().runs.cancel(runId, "no longer needed");
    const { visit } = await deps().runs.openVisitByHand(runId, "ask", "ana");

    expect(await briefOf(visit.id)).toMatchObject({ status: 200, body: { visitId: visit.id, runId, token: expect.any(String) } });
  });
});
