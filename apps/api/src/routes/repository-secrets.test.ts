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
const STALE_SEEN = new Date("2025-12-31T23:50:00Z");
const LONGEST_KEY = 253;
const LARGEST_VALUE = 65_536;
const ACCEPTED = 202;
const BAD_REQUEST = 400;
const VISIT = { authorization: `Bearer ${mintVisitToken("visit-1", new Date("2026-01-01T01:00:00Z"), VISIT_TOKEN_SECRET)}` };

async function register(cluster: string): Promise<void> {
  await server().inject({ method: "PUT", url: `/clusters/${cluster}`, headers: authHeaders(), payload: { tags: ["kind:agent"] } });
}

function report(cluster: string, headers = authHeaders(), sealingKey = VECTOR.sealingKey) {
  return server().inject({ method: "PUT", url: `/clusters/${cluster}/repository-secrets`, headers, payload: { sealingKey } });
}

async function ready(cluster: string): Promise<void> {
  await register(cluster);
  await report(cluster);
}

async function holding(cluster: string, key: string): Promise<void> {
  await ready(cluster);
  const { result } = await setKey(key);
  const own = result.changes.find((change) => change.clusterId === cluster);

  await settle(cluster, own?.id ?? "");
}

function deleteKey(key: string) {
  return injectJson<RepositorySecretQueued>(server(), { method: "DELETE", url: `/repository-secrets/keys/${key}?repo=${REPO}`, headers: authHeaders() });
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

async function queuedDelete(key: string): Promise<{ clusters: string[]; ids: string[] }> {
  const { result } = await deleteKey(key);
  const { changes } = result;

  return { clusters: changes.map((change) => change.clusterId), ids: changes.map((change) => change.id) };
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

  it("shows the key cluster east settled as set, and that east can take another", async () => {
    await holding("east", "npm-token");

    expect(await onEast()).toEqual({ clusterId: "east", live: true, ready: true, keys: ["npm-token"], observedAt: NOW, pending: [], failed: [] });
  });

  it("shows a key as gone once its cluster settled the delete of it", async () => {
    await holding("east", "npm-token");
    const { ids } = await queuedDelete("npm-token");

    await settle("east", ids[0]);
    const east = await onEast();

    expect(east?.keys).toEqual([]);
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
    await holding("east", "npm-token");
    const response = await deleteKey("npm-token");

    expect({ status: response.statusCode, east: await changesOf("east") }).toMatchObject({ status: 202, east: [{ key: "npm-token", action: "delete", sealed: null }] });
  });

  it("queues a delete for cluster west too, whose token was revoked after it took the key, and a set for east alone, naming west as skipped", async () => {
    await holding("east", "npm-token");
    await holding("west", "npm-token");
    await server().inject({ method: "POST", url: "/clusters/west/token", headers: authHeaders(), payload: { revokePrevious: true } });
    const removal = await queuedDelete("npm-token");
    const { result } = await setKey("license-key");
    const { changes, skipped } = result;

    expect({ removal: removal.clusters, set: changes.map((change) => change.clusterId), skipped }).toEqual({ removal: ["east", "west"], set: ["east"], skipped: ["west"] });
  });

  it("queues a delete of npm-token for cluster west, which holds it and cannot take the new value, so the old one does not outlive the set", async () => {
    await holding("east", "npm-token");
    await holding("west", "npm-token");
    await server().inject({ method: "POST", url: "/clusters/west/token", headers: authHeaders(), payload: { revokePrevious: true } });
    const { result } = await setKey("npm-token");
    const west = await changesOf("west");

    expect({ skipped: result.skipped, west: west.map(({ key, action, sealed }) => ({ key, action, sealed })) }).toEqual({ skipped: ["west"], west: [{ key: "npm-token", action: "delete", sealed: null }] });
  });

  it("queues a delete for cluster west, whose token was revoked before it settled the set of the key, since it may have written it all the same", async () => {
    await ready("east");
    await ready("west");
    await setKey("npm-token");
    await server().inject({ method: "POST", url: "/clusters/west/token", headers: authHeaders(), payload: { revokePrevious: true } });
    const removal = await queuedDelete("npm-token");

    expect(removal.clusters).toEqual(["east", "west"]);
  });

  it("forgets a removed cluster's keys and changes", async () => {
    await holding("east", "npm-token");
    await setKey("license-key");
    await server().inject({ method: "DELETE", url: "/clusters/east", headers: authHeaders() });

    expect(await storedText("select cluster_id as text from cluster_secret_reports union all select cluster_id from cluster_repository_secrets union all select cluster_id from repository_secret_changes")).toEqual([]);
  });

  it("drops the sets sealed for a cluster whose token is revoked, and takes none for it until its agent reports again", async () => {
    await ready("east");
    await setKey("npm-token");
    await server().inject({ method: "POST", url: "/clusters/east/token", headers: authHeaders(), payload: { revokePrevious: true } });
    const refused = await setKey("npm-token");

    expect({ left: await changesOf("east"), refused: refused.statusCode }).toEqual({ left: [], refused: 409 });
  });

  it("keeps a cluster's sealing key and the sets sealed for it when its token is rotated and the previous one stays good", async () => {
    await ready("east");
    await setKey("npm-token");
    await server().inject({ method: "POST", url: "/clusters/east/token", headers: authHeaders(), payload: {} });
    const again = await setKey("license-key");
    const handed = await changesOf("east");

    expect({ again: again.statusCode, handed: handed.map((change) => change.key) }).toEqual({ again: ACCEPTED, handed: ["npm-token", "license-key"] });
  });

  it("answers 409 to a set when no cluster is ready to take it", async () => {
    await register("east");
    const response = await setKey("npm-token");

    expect({ status: response.statusCode, detail: response.result.detail }).toEqual({ status: 409, detail: "no live cluster has reported a sealing key, so none can take a secret" });
  });

  it("queues nothing for a set it answers 409 to", async () => {
    await register("east");
    await setKey("npm-token");

    expect(await storedText("select key as text from repository_secret_changes")).toEqual([]);
  });

  it("skips cluster west for a set, though it reported a sealing key, once it has not been seen for ten minutes, and tells it to drop the key", async () => {
    await ready("east");
    await ready("west");
    await pool().query("update clusters set last_seen_at = $1 where id = $2", [STALE_SEEN, "west"]);
    const { result } = await setKey("npm-token");
    const handed = await changesOf("west");

    expect({ skipped: result.skipped, set: result.changes.map((change) => change.clusterId), west: handed.map((change) => change.action) }).toEqual({ skipped: ["west"], set: ["east"], west: ["delete"] });
  });

  it("keeps a delete waiting for cluster west while it is away, and hands it over when its agent asks again", async () => {
    await holding("west", "npm-token");
    await pool().query("update clusters set last_seen_at = $1 where id = $2", [STALE_SEEN, "west"]);
    await deleteKey("npm-token");
    const handed = await changesOf("west");

    expect(handed.map((change) => `${change.action} ${change.key}`)).toEqual(["delete npm-token"]);
  });

  it("no longer shows a failed set once the key is set again and the cluster made that change", async () => {
    await ready("east");
    const failed = await queuedSet("npm-token");

    await settle("east", failed.ids[0], { error: "sealed for a key this agent no longer holds" });
    const again = await queuedSet("npm-token");

    await settle("east", again.ids[0]);
    const east = await onEast();

    expect({ failed: east?.failed, keys: east?.keys }).toEqual({ failed: [], keys: ["npm-token"] });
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

  it.each([
    { label: "a key with a space", url: `/repository-secrets/keys/npm%20token?repo=${REPO}` },
    { label: "no repository", url: "/repository-secrets/keys/npm-token" },
  ])("answers 400 to a delete with $label", async ({ url }) => {
    const response = await server().inject({ method: "DELETE", url, headers: authHeaders() });

    expect(response.statusCode).toBe(BAD_REQUEST);
  });

  it("never answers a value: the view of a Secret with a queued set holds none of it", async () => {
    await ready("east");
    await setKey("npm-token");
    const seen = await view();

    expect(JSON.stringify(seen.result)).not.toContain("npm_s3cret");
  });

  it("never answers a value: neither the answer to a set, nor to a delete, nor the changes a cluster is handed hold it in the clear", async () => {
    await ready("east");
    const queued = await setKey("npm-token");
    const handed = await changesOf("east");
    const removed = await deleteKey("npm-token");

    expect(JSON.stringify([queued.result, handed, removed.result])).not.toContain("npm_s3cret");
  });

  it("takes a key of 253 characters that uses every character a key may have, with a value of exactly 64 KiB", async () => {
    await ready("east");
    const longest = `Az09-_.${"k".repeat(LONGEST_KEY - "Az09-_.".length)}`;
    const queued = await setKey(longest, { repo: REPO, value: "v".repeat(LARGEST_VALUE) });

    expect(queued.statusCode).toBe(ACCEPTED);
  });
});

describe("a repository's secrets, as a cluster agent reaches them", () => {
  it("lets a cluster token report, read its changes and settle one for its own cluster", async () => {
    const east = await ownToken("east");

    await register("east");
    const reported = await report("east", east);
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
      report("east", west),
      server().inject({ method: "GET", url: "/clusters/east/repository-secret-changes", headers: west }),
      settle("east", ids[0], undefined, west),
      server().inject({ method: "GET", url: `/repository-secrets?repo=${REPO}`, headers: west }),
      server().inject({ method: "PUT", url: "/repository-secrets/keys/npm-token", headers: west, payload: { repo: REPO, value: "x" } }),
      server().inject({ method: "DELETE", url: `/repository-secrets/keys/npm-token?repo=${REPO}`, headers: west }),
    ]);

    expect(asked.map((response) => response.statusCode)).toEqual([403, 403, 403, 403, 403, 403]);
  });

  it.each([
    { label: "no X25519 public key", sealingKey: Buffer.from("not a key").toString("base64") },
    { label: "the point of order one, which no value can be sealed for", sealingKey: `${"A".repeat(43)}=` },
  ])("answers 400 to a report whose sealing key is $label, and takes no set for that cluster", async ({ sealingKey }) => {
    await register("east");
    const reported = await report("east", authHeaders(), sealingKey);
    const set = await setKey("npm-token");

    expect({ reported: reported.statusCode, set: set.statusCode }).toEqual({ reported: 400, set: 409 });
  });

  it("answers 400 to a report that lists Secrets, which no cluster agent may read", async () => {
    await register("east");
    const response = await server().inject({ method: "PUT", url: "/clusters/east/repository-secrets", headers: authHeaders(), payload: { sealingKey: VECTOR.sealingKey, secrets: [{ name: "ghcr-pull", keys: [".dockerconfigjson"] }] } });

    expect(response.statusCode).toBe(400);
  });

  it.each([
    { label: "an empty error", payload: { error: "" } },
    { label: "a field it does not know", payload: { error: "failed", extra: true } },
  ])("answers 400 to a settlement with $label, and the change stays pending", async ({ payload }) => {
    await ready("east");
    const { ids } = await queuedSet("npm-token");
    const response = await settle("east", ids[0], payload);
    const handed = await changesOf("east");

    expect({ status: response.statusCode, pending: handed.map((change) => change.id) }).toEqual({ status: BAD_REQUEST, pending: ids });
  });

  it("answers 404 to settling a change the cluster does not have", async () => {
    await ready("east");
    const response = await settle("east", "999");

    expect(response.statusCode).toBe(404);
  });
});
