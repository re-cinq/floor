import { describe, expect, it } from "vitest";
import { KubeRepositorySecrets, type HeldSecret, type RepositorySecretClient } from "./repository-secrets.js";

const SECRET = "agent-secrets-acme-shop-c566806a55dcd4dd";
const MANAGED = { labels: { "app.kubernetes.io/managed-by": "floor" } };
const encoded = (value: string) => Buffer.from(value, "utf8").toString("base64");

interface Calls {
  created: HeldSecret[];
  replaced: HeldSecret[];
}

function cluster(held: HeldSecret[], overrides: Partial<RepositorySecretClient> = {}): { store: KubeRepositorySecrets; calls: Calls } {
  const calls: Calls = { created: [], replaced: [] };
  const client: RepositorySecretClient = {
    listNamespacedSecret: () => Promise.resolve({ items: held }),
    readNamespacedSecret: ({ name }) => {
      const found = held.find((secret) => secret.metadata?.name === name);

      return found ? Promise.resolve(structuredClone(found)) : Promise.reject(Object.assign(new Error("not found"), { code: 404 }));
    },
    createNamespacedSecret: ({ body }) => {
      calls.created.push(body);

      return Promise.resolve({});
    },
    replaceNamespacedSecret: ({ body }) => {
      calls.replaced.push(body);

      return Promise.resolve({});
    },
    ...overrides,
  };

  return { store: new KubeRepositorySecrets("lore-floor", () => client), calls };
}

describe("KubeRepositorySecrets.held", () => {
  it("lists the repository Secrets with their keys sorted and who made each, and no other Secret of the namespace", async () => {
    const { store } = cluster([
      { metadata: { name: SECRET, ...MANAGED }, data: { "npm-token": "eA==", "license-key": "eA==" } },
      { metadata: { name: "agent-secrets-acme-docs-0000000000000000" }, data: { token: "eA==" } },
      { metadata: { name: "agent-secrets" }, data: { ANTHROPIC_API_KEY: "eA==" } },
      { metadata: { name: "ghcr-pull" }, data: { ".dockerconfigjson": "eA==" } },
    ]);

    expect(await store.held()).toEqual([
      { name: SECRET, keys: ["license-key", "npm-token"], managed: true },
      { name: "agent-secrets-acme-docs-0000000000000000", keys: ["token"], managed: false },
    ]);
  });
});

describe("KubeRepositorySecrets.setKey", () => {
  it("makes the Secret, labelled as the floor's and annotated with its repository, when the namespace holds none", async () => {
    const { store, calls } = cluster([]);

    await store.setKey({ secret: SECRET, repo: "github.com/acme/shop", key: "npm-token", value: "npm_s3cret" });

    expect(calls).toEqual({
      created: [{ metadata: { name: SECRET, labels: { "app.kubernetes.io/managed-by": "floor" }, annotations: { "floor.re-cinq.com/repository": "github.com/acme/shop" } }, type: "Opaque", data: { "npm-token": encoded("npm_s3cret") } }],
      replaced: [],
    });
  });

  it("sets the key in a Secret the floor made and keeps its other keys and its resourceVersion", async () => {
    const { store, calls } = cluster([{ metadata: { name: SECRET, resourceVersion: "41", ...MANAGED }, data: { "license-key": "a2VwdA==" } }]);

    await store.setKey({ secret: SECRET, repo: "github.com/acme/shop", key: "npm-token", value: "npm_s3cret" });

    expect(calls).toEqual({ created: [], replaced: [{ metadata: { name: SECRET, resourceVersion: "41", ...MANAGED }, data: { "license-key": "a2VwdA==", "npm-token": encoded("npm_s3cret") } }] });
  });

  it("refuses a Secret made outside the floor and writes nothing", async () => {
    const { store, calls } = cluster([{ metadata: { name: SECRET }, data: { "npm-token": "b2xk" } }]);
    const refusal = await store.setKey({ secret: SECRET, repo: "github.com/acme/shop", key: "npm-token", value: "new" }).catch((err: Error) => err.message);

    expect({ refusal, calls }).toEqual({ refusal: `the Secret ${SECRET} was made outside the floor: change it where it was made`, calls: { created: [], replaced: [] } });
  });

  it.each(["agent-secrets", "agent-secrets-", "ghcr-pull"])("refuses to write %j, which is no repository Secret, without reading it", async (name) => {
    const { store, calls } = cluster([{ metadata: { name, ...MANAGED }, data: {} }]);
    const refused = await store.setKey({ secret: name, repo: "github.com/acme/shop", key: "ANTHROPIC_API_KEY", value: "stolen" }).then(
      () => false,
      () => true,
    );

    expect({ refused, calls }).toEqual({ refused: true, calls: { created: [], replaced: [] } });
  });

  it("reads again and writes once more when another writer changed the Secret in between", async () => {
    let writes = 0;
    const { store } = cluster([{ metadata: { name: SECRET, ...MANAGED }, data: {} }], {
      replaceNamespacedSecret: () => {
        writes += 1;

        return writes === 1 ? Promise.reject(Object.assign(new Error("conflict"), { code: 409 })) : Promise.resolve({});
      },
    });

    await store.setKey({ secret: SECRET, repo: "github.com/acme/shop", key: "npm-token", value: "x" });

    expect(writes).toBe(2);
  });
});

describe("KubeRepositorySecrets.deleteKey", () => {
  it("removes the key and keeps the others", async () => {
    const { store, calls } = cluster([{ metadata: { name: SECRET, ...MANAGED }, data: { "npm-token": "eA==", "license-key": "a2VwdA==" } }]);

    await store.deleteKey(SECRET, "npm-token");

    expect(calls.replaced).toEqual([{ metadata: { name: SECRET, ...MANAGED }, data: { "license-key": "a2VwdA==" } }]);
  });

  it.each([
    { label: "the namespace holds no such Secret", held: [] },
    { label: "the Secret holds no such key", held: [{ metadata: { name: SECRET, ...MANAGED }, data: { "license-key": "a2VwdA==" } }] },
  ])("writes nothing when $label", async ({ held }) => {
    const { store, calls } = cluster(held);

    await store.deleteKey(SECRET, "npm-token");

    expect(calls).toEqual({ created: [], replaced: [] });
  });

  it("refuses a Secret made outside the floor", async () => {
    const { store } = cluster([{ metadata: { name: SECRET }, data: { "npm-token": "eA==" } }]);

    await expect(store.deleteKey(SECRET, "npm-token")).rejects.toThrow("was made outside the floor");
  });
});
