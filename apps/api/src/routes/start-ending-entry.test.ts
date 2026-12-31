import { describe, expect, it } from "vitest";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";
import { tickDispatcherUntilIdle } from "../test-fixtures.js";

const { server, deps } = setupTestServer();

async function digestStartedThenLooped(): Promise<string> {
  await deps().definitions.put("line", "digest", { entry: "done", exit: "done", args: {}, nodes: [{ id: "done" }], edges: [] });
  const started = await injectJson<{ run: { id: string } }>(server(), { method: "POST", url: "/assembly-lines/digest/start", headers: authHeaders(), payload: { repo: "r", startItems: {} } });
  const { run } = started.result;

  await tickDispatcherUntilIdle(deps());

  return run.id;
}

describe("POST /assembly-lines/:id/start on a line whose entry is its exit", () => {
  it("reads as success with no visits once the loop has run", async () => {
    const runId = await digestStartedThenLooped();

    const response = await injectJson<{ run: { outcome: string } }>(server(), { method: "GET", url: `/assembly-runs/${runId}`, headers: authHeaders() });
    const { run } = response.result;
    const visits = await deps().runs.visits(runId);

    expect({ outcome: run.outcome, visits }).toEqual({ outcome: "success", visits: [] });
  });
});
