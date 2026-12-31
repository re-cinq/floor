import { afterAll, describe, expect, it } from "vitest";
import { startFakeGitProvider } from "../fake-git-provider.js";
import { fixDispatched } from "../git-fixtures.js";
import { VISIT_TOKEN_SECRET, injectJson, setupTestServer } from "../test-server.js";
import { mintVisitToken } from "../visit-token.js";

const provider = await startFakeGitProvider();
const { server, deps, loop } = setupTestServer({ gitCredentialUrl: provider.url, gitCredentialToken: "test-git-credential-token" });

afterAll(async () => {
  await provider.close();
});

const DEADLINE = new Date("2026-01-01T01:00:00Z");

async function openVisit(access: "read" | "write"): Promise<{ runId: string; visitId: string }> {
  const visitId = access === "write" ? await fixDispatched({ deps: deps(), loop: loop() }, "github.com/re-cinq/floor") : await readingVisit();
  const visit = await deps().runs.visit(visitId);

  return { runId: visit!.runId, visitId };
}

async function readingVisit(): Promise<string> {
  const { definitions, runs } = deps();
  const needs = [{ name: "repo", kind: "git" as const, access: "read" as const }];

  await definitions.put("agent_definition", "reader", { settings: { prompt: "Read it.", image: "img:1", timeoutMinutes: 20 } });
  await definitions.put("station", "reader", { kind: "agent", agentDefinition: "reader", outcomes: ["success"], needs, produces: [] });
  await definitions.put("line", "read", { entry: "read", exit: "done", args: { repo: { kind: "git" } }, nodes: [{ id: "read", station: "reader" }, { id: "done" }], edges: [{ from: "read", to: "done", on: "success" }] });
  const { run } = await runs.start({ lineId: "read", repo: "github.com/re-cinq/floor", startItems: { repo: { kind: "git", ref: "github.com/re-cinq/floor@main", by: "start" } } });

  await loop().pass();
  const visits = await runs.visits(run.id);

  return visits[0]!.id;
}

async function answerTo(visitId: string): Promise<{ status: number; body: unknown; asked: string[] }> {
  const { asked } = provider;
  const before = asked.length;
  const headers = { authorization: `Bearer ${mintVisitToken(visitId, DEADLINE, VISIT_TOKEN_SECRET)}` };
  const response = await injectJson(server(), { method: "POST", url: `/station-runs/${visitId}/git-credential`, headers, payload: { repo: "re-cinq/floor" } });

  return { status: response.statusCode, body: response.result, asked: asked.slice(before).map((asking) => asking.access) };
}

function refused(detail: string): { status: number; body: unknown; asked: string[] } {
  return { status: 409, body: { type: "about:blank", title: "Conflict", status: 409, detail }, asked: [] };
}

function served(access: "read" | "write"): { status: number; body: unknown; asked: string[] } {
  return { status: 200, body: { username: "x-access-token", password: `ghs_${access}` }, asked: [access] };
}

const refusals = (["read", "write"] as const).flatMap((access) => [
  { access, ending: "was cancelled", end: (runId: string) => deps().runs.cancel(runId, "stopped by ana") },
  { access, ending: "settled as error", end: (runId: string) => deps().runs.fail(runId, "its station is gone") },
]);

describe("POST /station-runs/:id/git-credential, its run ended or running", () => {
  it.each(refusals)("returns 409 for $access on an open visit whose run $ending, asking the provider nothing", async ({ end, access }) => {
    const { runId, visitId } = await openVisit(access);

    await end(runId);

    expect(await answerTo(visitId)).toEqual(refused(`run "${runId}" has ended, so station run "${visitId}" is not dispatched`));
  });

  it("returns 409 saying the visit is already done for a reported visit, though its run has ended too", async () => {
    const { runId, visitId } = await openVisit("write");

    await deps().runs.report(visitId, { outcome: "success" });
    await loop().pass();

    const run = await deps().runs.get(runId);
    const answer = await answerTo(visitId);

    expect({ outcome: run?.outcome, answer }).toEqual({ outcome: "success", answer: refused(`station run "${visitId}" is already done`) });
  });

  it.each(["read", "write"] as const)("serves %s to an open visit of a running run", async (access) => {
    const { visitId } = await openVisit(access);

    expect(await answerTo(visitId)).toEqual(served(access));
  });

  it("serves write to the visit a start by hand opened on a cancelled run", async () => {
    const { runId } = await openVisit("write");

    await deps().runs.cancel(runId, "no longer needed");
    const { visit } = await deps().runs.openVisitByHand(runId, "fix", "ana");

    expect(await answerTo(visit.id)).toEqual(served("write"));
  });
});
