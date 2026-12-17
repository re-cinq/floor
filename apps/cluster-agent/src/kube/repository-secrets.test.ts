import { describe, expect, it } from "vitest";
import { KubeRepositorySecrets, type RepositorySecretClient, type WrittenSecret } from "./repository-secrets.js";

const SECRET = "agent-secrets-acme-shop-c566806a55dcd4dd";
const REPO = "github.com/acme/shop";
const encoded = (value: string) => Buffer.from(value, "utf8").toString("base64");
const refusedWith = (code: number) => () => Promise.reject(Object.assign(new Error(`HTTP ${code}`), { code }));

interface Calls {
  patched: { name: string; body: WrittenSecret }[];
  created: WrittenSecret[];
}

function cluster(overrides: Partial<RepositorySecretClient> = {}): { store: KubeRepositorySecrets; calls: Calls } {
  const calls: Calls = { patched: [], created: [] };
  const client: RepositorySecretClient = {
    patchNamespacedSecret: ({ name, body }) => {
      calls.patched.push({ name, body });

      return Promise.resolve({});
    },
    createNamespacedSecret: ({ body }) => {
      calls.created.push(body);

      return Promise.resolve({});
    },
    ...overrides,
  };

  return { store: new KubeRepositorySecrets("lore-floor", () => client), calls };
}

describe("KubeRepositorySecrets.setKey", () => {
  it("patches the one key into the Secret, naming no other key and reading nothing", async () => {
    const { store, calls } = cluster();

    await store.setKey({ secret: SECRET, repo: REPO, key: "npm-token", value: "npm_s3cret" });

    expect(calls).toEqual({ patched: [{ name: SECRET, body: { data: { "npm-token": encoded("npm_s3cret") } } }], created: [] });
  });

  it("makes the Secret, labelled as the floor's and annotated with its repository, when the namespace holds none", async () => {
    const { store, calls } = cluster({ patchNamespacedSecret: refusedWith(404) });

    await store.setKey({ secret: SECRET, repo: REPO, key: "npm-token", value: "npm_s3cret" });

    expect(calls.created).toEqual([
      {
        metadata: { name: SECRET, labels: { "app.kubernetes.io/managed-by": "floor" }, annotations: { "floor.re-cinq.com/repository": REPO } },
        type: "Opaque",
        data: { "npm-token": encoded("npm_s3cret") },
      },
    ]);
  });

  it("patches once more when the Secret was made by another change between its patch and its create", async () => {
    let patches = 0;
    const { store } = cluster({
      patchNamespacedSecret: () => {
        patches += 1;

        return patches === 1 ? refusedWith(404)() : Promise.resolve({});
      },
      createNamespacedSecret: refusedWith(409),
    });

    await store.setKey({ secret: SECRET, repo: REPO, key: "npm-token", value: "npm_s3cret" });

    expect(patches).toBe(2);
  });

  it("says the Secret was made outside the floor when the cluster's policy refuses the patch", async () => {
    const { store } = cluster({ patchNamespacedSecret: refusedWith(403) });
    const refusal = await store.setKey({ secret: SECRET, repo: REPO, key: "npm-token", value: "new" }).catch((err: Error) => err.message);

    expect(refusal).toBe(`the cluster refused the change to ${SECRET}: it was made outside the floor, or the cluster's policy does not let the floor's agent write it`);
  });

  it("says the same when the Secret is missing and the cluster's policy refuses to create it", async () => {
    const { store } = cluster({ patchNamespacedSecret: refusedWith(404), createNamespacedSecret: refusedWith(403) });
    const refusal = await store.setKey({ secret: SECRET, repo: REPO, key: "npm-token", value: "new" }).catch((err: Error) => err.message);

    expect(refusal).toBe(`the cluster refused the change to ${SECRET}: it was made outside the floor, or the cluster's policy does not let the floor's agent write it`);
  });

  it.each(["agent-secrets", "agent-secrets-", "ghcr-pull"])("refuses to write %j, which is no repository Secret, without asking the cluster", async (name) => {
    const { store, calls } = cluster();
    const refused = await store.setKey({ secret: name, repo: REPO, key: "ANTHROPIC_API_KEY", value: "stolen" }).then(
      () => false,
      () => true,
    );

    expect({ refused, calls }).toEqual({ refused: true, calls: { patched: [], created: [] } });
  });

  it("fails with the cluster's error when the patch fails for another reason", async () => {
    const { store } = cluster({ patchNamespacedSecret: refusedWith(500) });

    await expect(store.setKey({ secret: SECRET, repo: REPO, key: "npm-token", value: "x" })).rejects.toThrow("HTTP 500");
  });
});

describe("KubeRepositorySecrets.deleteKey", () => {
  it("patches the key away and names no other", async () => {
    const { store, calls } = cluster();

    await store.deleteKey(SECRET, "npm-token");

    expect(calls).toEqual({ patched: [{ name: SECRET, body: { data: { "npm-token": null } } }], created: [] });
  });

  it("has nothing to do, and makes nothing, when the namespace holds no such Secret", async () => {
    const { store, calls } = cluster({ patchNamespacedSecret: refusedWith(404) });

    await store.deleteKey(SECRET, "npm-token");

    expect(calls.created).toEqual([]);
  });

  it("refuses a name that is no repository Secret", async () => {
    const { store } = cluster();

    await expect(store.deleteKey("agent-secrets", "ANTHROPIC_API_KEY")).rejects.toThrow("is no repository Secret");
  });
});
