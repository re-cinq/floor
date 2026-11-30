import { describe, expect, it } from "vitest";
import { askDispatched } from "../gateway-fixtures.js";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, deps, loop } = setupTestServer();

const SUCCEEDED = { kind: "lifecycle", phase: "agent", status: "succeeded", exitCode: 0 };
const NEVER_ARRIVED = { kind: "lifecycle", phase: "agent", status: "failed", reason: "the agent ended (Succeeded) and its report never arrived" };

interface Dispatched {
  visitId: string;
  token: string;
}

async function answerDispatched(): Promise<Dispatched> {
  const { visitId } = await askDispatched({ deps: deps(), loop: loop() }, "r", []);
  const brief = await injectJson<{ token: string }>(server(), { method: "GET", url: `/station-runs/${visitId}/brief`, headers: authHeaders() });

  return { visitId, token: brief.result.token };
}

async function workerPosts(visit: Dispatched, payload: object): Promise<number> {
  const response = await injectJson(server(), { method: "POST", url: `/station-runs/${visit.visitId}/sink`, headers: { authorization: `Bearer ${visit.token}` }, payload });

  await loop().pass();

  return response.statusCode;
}

async function outcomeOf(visitId: string): Promise<string | undefined> {
  const visit = await deps().runs.visit(visitId);

  return visit!.report?.outcome;
}

describe("POST /station-runs/:id/sink, from the worker whose agent ended with no report", () => {
  it("fails the open visit with the worker's reason, posted under the visit's own token", async () => {
    const dispatched = await answerDispatched();

    await workerPosts(dispatched, NEVER_ARRIVED);
    const visit = await deps().runs.visit(dispatched.visitId);

    expect(visit!.report).toEqual({ outcome: "failed", error: "agent failed: the agent ended (Succeeded) and its report never arrived" });
  });

  it("answers 409 for a visit that reported after all, and keeps its success", async () => {
    const dispatched = await answerDispatched();

    await workerPosts(dispatched, SUCCEEDED);
    const statusCode = await workerPosts(dispatched, NEVER_ARRIVED);

    expect({ statusCode, outcome: await outcomeOf(dispatched.visitId) }).toEqual({ statusCode: 409, outcome: "success" });
  });

  it("keeps the success of a report the floor took and has not yet processed", async () => {
    const dispatched = await answerDispatched();

    await injectJson(server(), { method: "POST", url: `/station-runs/${dispatched.visitId}/sink`, headers: { authorization: `Bearer ${dispatched.token}` }, payload: SUCCEEDED });
    await workerPosts(dispatched, NEVER_ARRIVED);

    expect(await outcomeOf(dispatched.visitId)).toBe("success");
  });

  it("forged name: one visit's token cannot fail another visit, which stays open", async () => {
    const mine = await answerDispatched();
    const other = await answerDispatched();
    const statusCode = await workerPosts({ visitId: other.visitId, token: mine.token }, NEVER_ARRIVED);

    expect({ statusCode, outcome: await outcomeOf(other.visitId) }).toEqual({ statusCode: 403, outcome: undefined });
  });
});
