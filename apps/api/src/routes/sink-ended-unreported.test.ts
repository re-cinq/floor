import { describe, expect, it } from "vitest";
import { askDispatched } from "../gateway-fixtures.js";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, deps, loop } = setupTestServer();

const SUCCEEDED = { kind: "lifecycle", phase: "agent", status: "succeeded", exitCode: 0 };
const NEVER_ARRIVED = { kind: "lifecycle", phase: "agent", status: "failed", reason: "the agent ended (Succeeded) and its report never arrived" };

async function answerDispatched(): Promise<string> {
  const { visitId } = await askDispatched({ deps: deps(), loop: loop() }, "r", []);

  return visitId;
}

async function workerPosts(visitId: string, payload: object): Promise<number> {
  const response = await injectJson(server(), { method: "POST", url: `/station-runs/${visitId}/sink`, headers: authHeaders(), payload });

  await loop().pass();

  return response.statusCode;
}

describe("POST /station-runs/:id/sink, from the worker whose agent ended with no report", () => {
  it("fails the open visit with the worker's reason", async () => {
    const visitId = await answerDispatched();

    await workerPosts(visitId, NEVER_ARRIVED);
    const visit = await deps().runs.visit(visitId);

    expect(visit!.report).toEqual({ outcome: "failed", error: "agent failed: the agent ended (Succeeded) and its report never arrived" });
  });

  it("answers 409 for a visit that reported after all, and keeps its success", async () => {
    const visitId = await answerDispatched();

    await workerPosts(visitId, SUCCEEDED);
    const statusCode = await workerPosts(visitId, NEVER_ARRIVED);
    const visit = await deps().runs.visit(visitId);

    expect({ statusCode, outcome: visit!.report!.outcome }).toEqual({ statusCode: 409, outcome: "success" });
  });

  it("keeps the success of a report the floor took and has not yet processed", async () => {
    const visitId = await answerDispatched();

    await injectJson(server(), { method: "POST", url: `/station-runs/${visitId}/sink`, headers: authHeaders(), payload: SUCCEEDED });
    await workerPosts(visitId, NEVER_ARRIVED);
    const visit = await deps().runs.visit(visitId);

    expect(visit!.report!.outcome).toBe("success");
  });
});
