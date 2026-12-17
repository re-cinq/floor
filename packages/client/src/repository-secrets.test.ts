import { describe, expect, it } from "vitest";
import { createFloorClient, type FloorClient } from "./client.js";
import { FloorProblem } from "./problem.js";
import { serviceToken } from "./tokens.js";

interface Asked {
  url: string;
  method: string;
  body: unknown;
}

const requestOf = (url: unknown, init: RequestInit): Asked => ({ method: init.method ?? "GET", url: String(url), body: init.body ? JSON.parse(String(init.body)) : null });

function floorAnswering(status: number, body?: unknown): { asked: Asked[]; client: FloorClient } {
  const asked: Asked[] = [];
  const contentType = status >= 400 ? "application/problem+json" : "application/json";

  const fetchFn: typeof fetch = (url, init = {}) => {
    asked.push(requestOf(url, init));

    return Promise.resolve(new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": contentType } }));
  };

  return { asked, client: createFloorClient({ url: "http://floor.test", token: serviceToken("service-token"), fetchFn }) };
}

const REPO = "github.com/acme/shop";
const VIEW = { repo: REPO, secret: "agent-secrets-acme-shop-c566806a55dcd4dd", clusters: [] };
const QUEUED = { secret: VIEW.secret, changes: [{ clusterId: "east", id: "7" }], skipped: ["west"] };
const SEALING_KEY = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

describe("the client's repository secrets", () => {
  it("reads the Secret of github.com/acme/shop with the repository in the query", async () => {
    const { asked, client } = floorAnswering(200, VIEW);
    const view = await client.repositorySecrets.get(REPO);

    expect({ view, asked }).toEqual({ view: VIEW, asked: [{ url: "http://floor.test/repository-secrets?repo=github.com%2Facme%2Fshop", method: "GET", body: null }] });
  });

  it("sets npm-token with the repository and the value in the body", async () => {
    const { asked, client } = floorAnswering(202, QUEUED);
    const queued = await client.repositorySecrets.setKey(REPO, "npm-token", "npm_s3cret");

    expect({ queued, asked }).toEqual({ queued: QUEUED, asked: [{ url: "http://floor.test/repository-secrets/keys/npm-token", method: "PUT", body: { repo: REPO, value: "npm_s3cret" } }] });
  });

  it("deletes npm-token with the repository in the query", async () => {
    const { asked, client } = floorAnswering(202, QUEUED);
    const queued = await client.repositorySecrets.deleteKey(REPO, "npm-token");

    expect({ queued, asked }).toEqual({ queued: QUEUED, asked: [{ url: "http://floor.test/repository-secrets/keys/npm-token?repo=github.com%2Facme%2Fshop", method: "DELETE", body: null }] });
  });

  it("throws the floor's refusal when no cluster can take a secret", async () => {
    const { client } = floorAnswering(409, { title: "Conflict", status: 409, detail: "no live cluster has reported a sealing key, so none can take a secret" });

    await expect(client.repositorySecrets.setKey(REPO, "npm-token", "x")).rejects.toBeInstanceOf(FloorProblem);
  });

  it("reports cluster east's sealing key and Secrets", async () => {
    const { asked, client } = floorAnswering(204);

    await client.repositorySecrets.report("east", { sealingKey: SEALING_KEY });

    expect(asked).toEqual([{ url: "http://floor.test/clusters/east/repository-secrets", method: "PUT", body: { sealingKey: SEALING_KEY } }]);
  });

  it("reads cluster east's unsettled changes", async () => {
    const change = { id: "7", secret: VIEW.secret, repo: REPO, key: "npm-token", action: "delete", sealed: null };
    const { asked, client } = floorAnswering(200, [change]);
    const changes = await client.repositorySecrets.changes("east");

    expect({ changes, asked }).toEqual({ changes: [change], asked: [{ url: "http://floor.test/clusters/east/repository-secret-changes", method: "GET", body: null }] });
  });

  it.each([
    { label: "as made, with an empty body", error: undefined, body: {} },
    { label: "as failed, with its error", error: "the Secret was made outside the floor", body: { error: "the Secret was made outside the floor" } },
  ])("settles change 7 of cluster east $label", async ({ error, body }) => {
    const { asked, client } = floorAnswering(204);

    await client.repositorySecrets.settle("east", "7", error);

    expect(asked).toEqual([{ url: "http://floor.test/clusters/east/repository-secret-changes/7/settled", method: "POST", body }]);
  });
});
