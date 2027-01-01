import { describe, expect, it } from "vitest";
import { workStarted } from "../test-fixtures.js";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, deps } = setupTestServer();

const MISSING_RUN_ID = "00000000-0000-0000-0000-000000000000";

function cancelRun(runId: string, reason: string) {
  return injectJson(server(), { method: "POST", url: `/assembly-runs/${runId}/cancel`, headers: authHeaders(), payload: { reason } });
}

describe("POST /assembly-runs/:id/cancel refusals", () => {
  it("answers 400 for an id that names no run and for a run that has already settled", async () => {
    const { runId } = await workStarted(deps());
    await cancelRun(runId, "first cancel");

    const missing = await cancelRun(MISSING_RUN_ID, "no longer needed");
    const settled = await cancelRun(runId, "second cancel");

    expect({
      missing: { statusCode: missing.statusCode, result: missing.result },
      settled: { statusCode: settled.statusCode, result: settled.result },
    }).toEqual({
      missing: { statusCode: 400, result: { type: "about:blank", title: "Bad Request", status: 400, detail: `run "${MISSING_RUN_ID}" is already finished` } },
      settled: { statusCode: 400, result: { type: "about:blank", title: "Bad Request", status: 400, detail: `run "${runId}" is already finished` } },
    });
  });
});
