import { afterAll, describe, expect, it } from "vitest";
import { startFakeGitProvider } from "../fake-git-provider.js";
import { fixDispatched, fixDispatchedBySchedule, fixStartedByVisit, workDispatchedBySchedule } from "../git-fixtures.js";
import { SERVICE_TOKEN, VISIT_TOKEN_SECRET, injectJson, setupTestServer } from "../test-server.js";
import { mintVisitToken } from "../visit-token.js";

const GIT_CREDENTIAL_TOKEN = "test-git-credential-token";
const provider = await startFakeGitProvider();
const { server, deps, loop } = setupTestServer({ gitCredentialUrl: provider.url, gitCredentialToken: GIT_CREDENTIAL_TOKEN });

afterAll(async () => {
  await provider.close();
});

const DEADLINE = new Date("2026-01-01T01:00:00Z");
const SOMEONE_ELSE = "11111111-2222-3333-4444-555555555555";

interface Asking {
  repo?: string;
  startedOn?: string;
  tokenOf?: string;
}

async function ask(asking: Asking = {}) {
  const visitId = await fixDispatched({ deps: deps(), loop: loop() }, asking.startedOn ?? "github.com/re-cinq/floor");
  const token = mintVisitToken(asking.tokenOf ?? visitId, DEADLINE, VISIT_TOKEN_SECRET);

  return injectJson<{ username: string; password: string }>(server(), {
    method: "POST",
    url: `/station-runs/${visitId}/git-credential`,
    headers: { authorization: `Bearer ${token}` },
    payload: { repo: asking.repo ?? "re-cinq/floor" },
  });
}

async function askedFor(visitId: string) {
  const headers = { authorization: `Bearer ${mintVisitToken(visitId, DEADLINE, VISIT_TOKEN_SECRET)}` };

  await injectJson(server(), { method: "POST", url: `/station-runs/${visitId}/git-credential`, headers, payload: { repo: "re-cinq/floor" } });

  return provider.asked.at(-1);
}

describe("POST /station-runs/:id/git-credential", () => {
  it("answers re-cinq/floor with the pair git's credential helper reads", async () => {
    const response = await ask();

    expect(response.result).toEqual({ username: "x-access-token", password: "ghs_write" });
  });

  it("asks the provider with the git credential token, for the clone url and the access the need declares", async () => {
    await ask();

    expect(provider.asked.at(-1)).toMatchObject({ authorization: `Bearer ${GIT_CREDENTIAL_TOKEN}`, repoUrl: "https://github.com/re-cinq/floor", access: "write" });
  });

  it("names the asking visit and its run to the provider", async () => {
    const visitId = await fixDispatched({ deps: deps(), loop: loop() }, "github.com/re-cinq/floor");
    const headers = { authorization: `Bearer ${mintVisitToken(visitId, DEADLINE, VISIT_TOKEN_SECRET)}` };
    const brief = await deps().briefs.briefFor(visitId, "http://floor.test");

    await injectJson(server(), { method: "POST", url: `/station-runs/${visitId}/git-credential`, headers, payload: { repo: "re-cinq/floor" } });

    expect(provider.asked.at(-1)).toMatchObject({ visitId, runId: brief?.visit.runId });
  });

  it("tells the provider a service started the run, for a run a start request started", async () => {
    await ask();

    expect(provider.asked.at(-1)).toMatchObject({ start: { kind: "service" } });
  });

  it("tells the provider which schedule started the run, for a run a schedule's tick started", async () => {
    const visitId = await fixDispatchedBySchedule({ deps: deps(), loop: loop() }, "github.com/re-cinq/floor", "nightly-fix");

    expect(await askedFor(visitId)).toMatchObject({ start: { kind: "schedule", name: "nightly-fix" } });
  });

  it("tells the provider which schedule the run goes back to, for a run started by a visit of a run that schedule started", async () => {
    const parentVisitId = await workDispatchedBySchedule({ deps: deps(), loop: loop() }, "nightly-chain");
    const visitId = await fixStartedByVisit({ deps: deps(), loop: loop(), server: server() }, { repo: "github.com/re-cinq/floor", token: mintVisitToken(parentVisitId, DEADLINE, VISIT_TOKEN_SECRET) });

    expect(await askedFor(visitId)).toMatchObject({ visitId, start: { kind: "schedule", name: "nightly-chain" } });
  });

  it("never shows the provider the floor's service token", async () => {
    await ask();

    const lastAsked = provider.asked.at(-1);

    expect(lastAsked?.authorization).not.toContain(SERVICE_TOKEN);
  });

  it("other repository: refuses re-cinq/lore, which the visit was not given", async () => {
    const response = await ask({ repo: "re-cinq/lore" });

    expect(response.statusCode).toBe(403);
  });

  it("other repository: never asks the provider about it", async () => {
    const before = provider.asked.length;

    await ask({ repo: "re-cinq/lore" });

    expect(provider.asked.length).toBe(before);
  });

  it("stolen token: refuses another visit's token", async () => {
    const response = await ask({ tokenOf: SOMEONE_ELSE });

    expect(response.statusCode).toBe(403);
  });

  it("answers 502 when the provider refuses the repository", async () => {
    const response = await ask({ startedOn: "github.com/re-cinq/refused", repo: "re-cinq/refused" });

    expect(response.statusCode).toBe(502);
  });

  it("answers 400 to a request naming no repository", async () => {
    const visitId = await fixDispatched({ deps: deps(), loop: loop() }, "github.com/re-cinq/floor");
    const headers = { authorization: `Bearer ${mintVisitToken(visitId, DEADLINE, VISIT_TOKEN_SECRET)}` };
    const response = await injectJson(server(), { method: "POST", url: `/station-runs/${visitId}/git-credential`, headers, payload: {} });

    expect(response.statusCode).toBe(400);
  });

  it("answers 409 for a visit that has reported", async () => {
    const visitId = await fixDispatched({ deps: deps(), loop: loop() }, "github.com/re-cinq/floor");
    const headers = { authorization: `Bearer ${mintVisitToken(visitId, DEADLINE, VISIT_TOKEN_SECRET)}` };

    await deps().runs.report(visitId, { outcome: "success" });
    const response = await injectJson(server(), { method: "POST", url: `/station-runs/${visitId}/git-credential`, headers, payload: { repo: "re-cinq/floor" } });

    expect(response.statusCode).toBe(409);
  });

  it('answers 404 nothing is at <path> for the id "nope", while keeping no station run for a missing uuid', async () => {
    const before = provider.asked.length;
    const headers = { authorization: `Bearer ${SERVICE_TOKEN}` };
    const bad = await injectJson(server(), { method: "POST", url: "/station-runs/nope/git-credential", headers, payload: { repo: "re-cinq/floor" } });
    const missing = await injectJson(server(), { method: "POST", url: `/station-runs/${SOMEONE_ELSE}/git-credential`, headers, payload: { repo: "re-cinq/floor" } });

    expect({ bad: { statusCode: bad.statusCode, result: bad.result }, missing: { statusCode: missing.statusCode, result: missing.result }, askedDelta: provider.asked.length - before }).toEqual({
      bad: { statusCode: 404, result: { type: "about:blank", title: "Not Found", status: 404, detail: "nothing is at /station-runs/nope/git-credential" } },
      missing: { statusCode: 404, result: { type: "about:blank", title: "Not Found", status: 404, detail: `no station run "${SOMEONE_ELSE}"` } },
      askedDelta: 0,
    });
  });
});
