import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { RepositorySecretChange, RepositorySecretQueued, RepositorySecretView } from "@re-cinq/floor-contracts";
import { sealingKeyId } from "../sealing.js";
import { VISIT_TOKEN_SECRET, authHeaders, injectJson, setupTestServer } from "../test-server.js";
import { mintVisitToken } from "../visit-token.js";

const { server, pool } = setupTestServer();

const VECTOR = JSON.parse(readFileSync(new URL("../testdata/sealing-vector.json", import.meta.url), "utf8")) as { sealingKey: string };
const REPO = "github.com/acme/shop";
const SECRET = "agent-secrets-acme-shop-c566806a55dcd4dd";
const NOW = "2026-01-01T00:00:00.000Z";
const VISIT = { authorization: `Bearer ${mintVisitToken("visit-1", new Date("2026-01-01T01:00:00Z"), VISIT_TOKEN_SECRET)}` };

async function register(cluster: string): Promise<void> {
  await server().inject({ method: "PUT", url: `/clusters/${cluster}`, headers: authHeaders(), payload: { tags: ["kind:agent"] } });
}

function report(cluster: string, secrets: unknown[] = [], headers = authHeaders()) {
  return server().inject({ method: "PUT", url: `/clusters/${cluster}/repository-secrets`, headers, payload: { sealingKey: VECTOR.sealingKey, secrets } });
}

async function ready(cluster: string, secrets: unknown[] = []): Promise<void> {
  await register(cluster);
  await report(cluster, secrets);
}

function setKey(key: string, payload: object = { repo: REPO, value: "npm_s3cret" }) {
  return injectJson<RepositorySecretQueued & { detail?: string }>(server(), { method: "PUT", url: `/repository-secrets/keys/${key}`, headers: authHeaders(), payload });
}

function view(repo = REPO) {
  return injectJson<RepositorySecretView>(server(), { method: "GET", url: `/repository-secrets?repo=${encodeURIComponent(repo)}`, headers: authHeaders() });
}

async function changesOf(cluster: string, headers = authHeaders()): Promise<RepositorySecretChange[]> {
  const response = await injectJson<RepositorySecretChange[]>(server(), { method: "GET", url: `/clusters/${cluster}/repository-secret-changes`, headers });

  return response.result;
}

async function ownToken(cluster: string): Promise<{ authorization: string }> {
  const created = await injectJson<{ token: string }>(server(), { method: "POST", url: "/clusters", headers: authHeaders(), payload: { id: cluster, tags: ["kind:agent"] } });

  return { authorization: `Bearer ${created.result.token}` };
}

async function queuedSet(key: string): Promise<{ status: number; secret: string; clusters: string[]; ids: string[] }> {
  const { statusCode, result } = await setKey(key);
  const { secret, changes } = result;

  return { status: statusCode, secret, clusters: changes.map((change) => change.clusterId), ids: changes.map((change) => change.id) };
}

async function onEast(): Promise<RepositorySecretView["clusters"][number] | undefined> {
  const { result } = await view();

  return result.clusters[0];
}

function settle(cluster: string, id: string, payload?: object, headers = authHeaders()) {
  return server().inject({ method: "POST", url: `/clusters/${cluster}/repository-secret-changes/${id}/settled`, headers, payload });
}

async function storedText(sql: string): Promise<string[]> {
  const { rows } = await pool().query<{ text: string }>(sql);

  return rows.map((row) => row.text);
}

describe("a repository's secrets, as a service sees them", () => {
  it.each([
    { label: "no bearer token", headers: undefined, status: 401 },
    { label: "a visit token", headers: VISIT, status: 403 },
  ])("answers $status to $label on the view, a set and a delete", async ({ headers, status }) => {
    const asked = await Promise.all([
      server().inject({ method: "GET", url: `/repository-secrets?repo=${REPO}`, headers }),
      server().inject({ method: "PUT", url: "/repository-secrets/keys/npm-token", headers, payload: { repo: REPO, value: "x" } }),
      server().inject({ method: "DELETE", url: `/repository-secrets/keys/npm-token?repo=${REPO}`, headers }),
    ]);

    expect(asked.map((response) => response.statusCode)).toEqual([status, status, status]);
  });

  it("names the Secret of github.com/acme/shop, however the repository is spelled, with no cluster before any reported", async () => {
    const response = await view("GitHub.com/Acme/Shop");

    expect({ status: response.statusCode, body: response.result }).toEqual({ status: 200, body: { repo: REPO, secret: SECRET, clusters: [] } });
  });

  it("answers 400 to a view that names no repository", async () => {
    const response = await server().inject({ method: "GET", url: "/repository-secrets", headers: authHeaders() });

    expect(response.statusCode).toBe(400);
  });

  it("shows the keys cluster east holds, that the floor manages the Secret, and that east can take a change", async () => {
    await ready("east", [{ name: SECRET, keys: ["npm-token"], managed: true }]);

    expect(await onEast()).toEqual({ clusterId: "east", live: true, ready: true, exists: true, managed: true, keys: ["npm-token"], observedAt: NOW, pending: [], failed: [] });
  });

  it("queues a set for each ready cluster, sealed for that cluster, with the value nowhere in the database", async () => {
    await ready("east");
    await ready("west");
    const queued = await queuedSet("npm-token");
    const stored = await storedText("select sealed::text as text from repository_secret_changes");

    expect({ queued, east: await changesOf("east"), holdsValue: stored.join("").includes("npm_s3cret") }).toEqual({
      queued: { status: 202, secret: SECRET, clusters: ["east", "west"], ids: queued.ids },
      east: [{ id: queued.ids[0], secret: SECRET, repo: REPO, key: "npm-token", action: "set", sealed: expect.objectContaining({ keyId: sealingKeyId(VECTOR.sealingKey) }) }],
      holdsValue: false,
    });
  });

  it("shows a queued change as pending on its cluster until the cluster settles it", async () => {
    await ready("east");
    const { ids } = await queuedSet("npm-token");
    const before = await onEast();
    const settled = await settle("east", ids[0]);
    const after = await onEast();

    expect({ before: before?.pending, settled: settled.statusCode, after: after?.pending, left: await changesOf("east") }).toEqual({
      before: [{ id: ids[0], key: "npm-token", action: "set", createdAt: NOW }],
      settled: 204,
      after: [],
      left: [],
    });
  });

  it("shows a change the cluster could not make as failed with its error", async () => {
    await ready("east");
    const { ids } = await queuedSet("npm-token");

    await settle("east", ids[0], { error: "sealed for a key this agent no longer holds" });
    const east = await onEast();

    expect(east?.failed).toEqual([{ id: ids[0], key: "npm-token", action: "set", error: "sealed for a key this agent no longer holds", settledAt: NOW }]);
  });

  it("queues a delete with no sealed value", async () => {
    await ready("east", [{ name: SECRET, keys: ["npm-token"], managed: true }]);
    const response = await injectJson<RepositorySecretQueued>(server(), { method: "DELETE", url: `/repository-secrets/keys/npm-token?repo=${REPO}`, headers: authHeaders() });

    expect({ status: response.statusCode, east: await changesOf("east") }).toMatchObject({ status: 202, east: [{ key: "npm-token", action: "delete", sealed: null }] });
  });

  it("answers 409 to a set when no cluster is ready to take it", async () => {
    await register("east");
    const response = await setKey("npm-token");

    expect({ status: response.statusCode, detail: response.result.detail }).toEqual({ status: 409, detail: "no live cluster has reported a sealing key, so none can take a secret" });
  });

  it("answers 409 to a set and queues nothing when cluster east holds the Secret and the floor did not make it", async () => {
    await ready("east", [{ name: SECRET, keys: ["npm-token"], managed: false }]);
    await ready("west");
    const response = await setKey("license-key");

    expect({ status: response.statusCode, detail: response.result.detail, west: await changesOf("west") }).toEqual({
      status: 409,
      detail: `cluster "east" holds ${SECRET}, which was made outside the floor: change it where it was made`,
      west: [],
    });
  });

  it.each([
    { label: "a key with a slash", key: "npm%2Ftoken", payload: { repo: REPO, value: "x" } },
    { label: "a key with a space", key: "npm%20token", payload: { repo: REPO, value: "x" } },
    { label: "an empty value", key: "npm-token", payload: { repo: REPO, value: "" } },
    { label: "no repository", key: "npm-token", payload: { value: "x" } },
    { label: "a value over 64 KiB", key: "npm-token", payload: { repo: REPO, value: "x".repeat(65_537) } },
    { label: "a field it does not know", key: "npm-token", payload: { repo: REPO, value: "x", namespace: "kube-system" } },
  ])("answers 400 to a set with $label", async ({ key, payload }) => {
    await ready("east");
    const response = await setKey(key, payload);

    expect(response.statusCode).toBe(400);
  });

  it("never answers a value: the view of a Secret with a queued set holds none of it", async () => {
    await ready("east");
    await setKey("npm-token");
    const seen = await view();

    expect(JSON.stringify(seen.result)).not.toContain("npm_s3cret");
  });
});

describe("a repository's secrets, as a cluster agent reaches them", () => {
  it("lets a cluster token report, read its changes and settle one for its own cluster", async () => {
    const east = await ownToken("east");

    await register("east");
    const reported = await report("east", [], east);
    const { ids } = await queuedSet("npm-token");
    const read = await changesOf("east", east);
    const settled = await settle("east", ids[0], undefined, east);

    expect({ reported: reported.statusCode, read: read.map((change) => change.id), settled: settled.statusCode }).toEqual({ reported: 204, read: ids, settled: 204 });
  });

  it("answers 403 to a cluster token on another cluster's report, changes and settlement, and on the service's routes", async () => {
    const west = await ownToken("west");

    await ready("east");
    const { ids } = await queuedSet("npm-token");
    const asked = await Promise.all([
      report("east", [], west),
      server().inject({ method: "GET", url: "/clusters/east/repository-secret-changes", headers: west }),
      settle("east", ids[0], undefined, west),
      server().inject({ method: "GET", url: `/repository-secrets?repo=${REPO}`, headers: west }),
      server().inject({ method: "PUT", url: "/repository-secrets/keys/npm-token", headers: west, payload: { repo: REPO, value: "x" } }),
    ]);

    expect(asked.map((response) => response.statusCode)).toEqual([403, 403, 403, 403, 403]);
  });

  it("answers 400 to a report whose sealing key is no X25519 public key", async () => {
    await register("east");
    const response = await server().inject({ method: "PUT", url: "/clusters/east/repository-secrets", headers: authHeaders(), payload: { sealingKey: "bm90IGEga2V5", secrets: [] } });

    expect(response.statusCode).toBe(400);
  });

  it("answers 404 to settling a change the cluster does not have", async () => {
    await ready("east");
    const response = await settle("east", "999");

    expect(response.statusCode).toBe(404);
  });

  it("keeps only a report's Secrets named agent-secrets-, so a cluster cannot list another Secret's keys to the floor", async () => {
    await register("east");
    await report("east", [
      { name: SECRET, keys: ["npm-token"], managed: true },
      { name: "agent-secrets", keys: ["ANTHROPIC_API_KEY"], managed: false },
      { name: "ghcr-pull", keys: [".dockerconfigjson"], managed: false },
    ]);

    expect(await storedText("select name as text from cluster_repository_secrets order by name")).toEqual([SECRET]);
  });
});
