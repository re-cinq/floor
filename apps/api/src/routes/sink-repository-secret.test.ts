import { describe, expect, it } from "vitest";
import type { VisitBrief } from "@re-cinq/floor-contracts";
import { dispatchedWith } from "../gateway-fixtures.js";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, deps, loop } = setupTestServer({ baseUrl: "https://floor.example.com" });

const NPM_TOKEN = { name: "NPM_TOKEN", ref: "npm-token" };

async function briefOf(visitId: string) {
  return injectJson<VisitBrief>(server(), { method: "GET", url: `/station-runs/${visitId}/brief`, headers: authHeaders() });
}

async function asked(repo: string, config: Record<string, unknown>) {
  const { visitId } = await dispatchedWith({ deps: deps(), loop: loop() }, repo, config);

  return briefOf(visitId);
}

describe("GET /station-runs/:id/brief, for a definition that names secrets", () => {
  it("names the Secret of the run's repository, github.com/acme/shop, for the secrets to be read from", async () => {
    const { result } = await asked("GitHub.com/Acme/Shop", { secrets: [NPM_TOKEN] });

    expect(result.repositorySecret).toBe("agent-secrets-acme-shop-c566806a55dcd4dd");
  });

  it("tells the executor which secrets the definition names", async () => {
    const { result } = await asked("github.com/acme/shop", { secrets: [NPM_TOKEN] });

    expect(result.settings?.secrets).toEqual([NPM_TOKEN]);
  });

  it("names no Secret for a definition that names no secrets", async () => {
    const { result } = await asked("github.com/acme/shop", {});

    expect(result.repositorySecret).toBeUndefined();
  });

  it("gives no brief for a run that has no repository whose Secret could be read", async () => {
    const { runs } = deps();

    await asked("github.com/acme/shop", { secrets: [NPM_TOKEN] });
    const { run } = await runs.start({ lineId: "ask", repo: null, startItems: {} });

    await loop().pass();
    const visit = (await runs.visits(run.id)).find((open) => !open.report)!;
    const response = await briefOf(visit.id);

    expect(response.statusCode).toBe(409);
  });
});
