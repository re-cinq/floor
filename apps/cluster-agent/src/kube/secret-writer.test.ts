import { describe, expect, it, vi } from "vitest";
import { KubeSecretKeyWriter, type SecretClient } from "./secret-writer.js";

function fakeCore(overrides: Partial<SecretClient> = {}): SecretClient {
  return {
    readNamespacedSecret: vi.fn(() => Promise.resolve({ data: {} })),
    replaceNamespacedSecret: vi.fn(() => Promise.resolve({})),
    ...overrides,
  } as SecretClient;
}

describe("KubeSecretKeyWriter.setKey", () => {
  it("base64-encodes the value into the named key, leaving other keys untouched", async () => {
    let sent: Record<string, string> | undefined;
    const core = fakeCore({
      readNamespacedSecret: () =>
        Promise.resolve({ data: { other: "dW50b3VjaGVk" } }),
      replaceNamespacedSecret: (args) => {
        sent = args.body.data;

        return Promise.resolve({});
      },
    });

    await new KubeSecretKeyWriter("floor-agents", () => core).setKey(
      "agent-secrets",
      "GH_TOKEN_abc",
      "ghs_livetoken",
    );

    expect(sent).toEqual({
      other: "dW50b3VjaGVk",
      GH_TOKEN_abc: Buffer.from("ghs_livetoken", "utf8").toString("base64"),
    });
  });

  it("retries the read-modify-replace on a conflict, so a concurrent writer's key is not dropped", async () => {
    let attempts = 0;
    const core = fakeCore({
      readNamespacedSecret: () => Promise.resolve({ data: {} }),
      replaceNamespacedSecret: () => {
        attempts += 1;

        return attempts < 3 ? Promise.reject({ code: 409 }) : Promise.resolve({});
      },
    });

    await new KubeSecretKeyWriter("floor-agents", () => core).setKey(
      "agent-secrets",
      "k",
      "v",
    );

    expect(attempts).toBe(3);
  });

  it("gives up after five attempts and rethrows the conflict", async () => {
    const core = fakeCore({
      replaceNamespacedSecret: () => Promise.reject({ code: 409 }),
    });

    await expect(
      new KubeSecretKeyWriter("floor-agents", () => core).setKey("agent-secrets", "k", "v"),
    ).rejects.toMatchObject({ code: 409 });
  });

  it("rethrows a non-conflict failure immediately", async () => {
    const core = fakeCore({ replaceNamespacedSecret: () => Promise.reject({ code: 403 }) });

    await expect(
      new KubeSecretKeyWriter("floor-agents", () => core).setKey("agent-secrets", "k", "v"),
    ).rejects.toMatchObject({ code: 403 });
  });

  it("never retries a non-conflict failure", async () => {
    let attempts = 0;
    const core = fakeCore({
      replaceNamespacedSecret: () => {
        attempts += 1;

        return Promise.reject({ code: 403 });
      },
    });

    await new KubeSecretKeyWriter("floor-agents", () => core)
      .setKey("agent-secrets", "k", "v")
      .catch(() => undefined);

    expect(attempts).toBe(1);
  });
});

describe("KubeSecretKeyWriter.deleteKey", () => {
  it("removes only the named key", async () => {
    let sent: Record<string, string> | undefined;
    const core = fakeCore({
      readNamespacedSecret: () =>
        Promise.resolve({ data: { keep: "a2VlcA==", drop: "ZHJvcA==" } }),
      replaceNamespacedSecret: (args) => {
        sent = args.body.data;

        return Promise.resolve({});
      },
    });

    await new KubeSecretKeyWriter("floor-agents", () => core).deleteKey(
      "agent-secrets",
      "drop",
    );

    expect(sent).toEqual({ keep: "a2VlcA==" });
  });
});

describe("KubeSecretKeyWriter.replaceKeys", () => {
  async function replaced(held: Record<string, string>, entries: Record<string, string>): Promise<{ sent: Record<string, string> | undefined; writes: number }> {
    let sent: Record<string, string> | undefined;
    let writes = 0;
    const core = fakeCore({
      readNamespacedSecret: () => Promise.resolve({ data: { ...held } }),
      replaceNamespacedSecret: (args) => {
        sent = args.body.data;
        writes += 1;

        return Promise.resolve({});
      },
    });

    await new KubeSecretKeyWriter("floor-agents", () => core).replaceKeys("agent-secrets", "visit-v1-gateway-token.", entries);

    return { sent, writes };
  }

  const HELD = { "visit-v1-token": "a2VlcA==", "visit-v2-gateway-token.search": "a2VlcA==", "visit-v1-gateway-token.search": "b2xk", "visit-v1-gateway-token.gone": "b2xk" };

  it("sets the new entries base64-encoded and drops every other key under the prefix, in one write that leaves the rest untouched", async () => {
    const outcome = await replaced(HELD, { "visit-v1-gateway-token.search": "Bearer jwt-new" });

    expect(outcome).toEqual({
      sent: { "visit-v1-token": "a2VlcA==", "visit-v2-gateway-token.search": "a2VlcA==", "visit-v1-gateway-token.search": Buffer.from("Bearer jwt-new", "utf8").toString("base64") },
      writes: 1,
    });
  });

  it("only removes the keys under the prefix when given no entries", async () => {
    const outcome = await replaced(HELD, {});

    expect(outcome.sent).toEqual({ "visit-v1-token": "a2VlcA==", "visit-v2-gateway-token.search": "a2VlcA==" });
  });
});

function staleRefusingCore(initial: Record<string, string> = {}): { core: SecretClient; held: () => Record<string, string> } {
  let version = 1;
  let entries = { ...initial };
  const core: SecretClient = {
    readNamespacedSecret: async () => {
      await Promise.resolve();

      return { metadata: { resourceVersion: String(version) }, data: { ...entries } };
    },
    replaceNamespacedSecret: async ({ body }) => {
      await Promise.resolve();

      if (body.metadata?.resourceVersion !== String(version)) throw { code: 409 };

      version += 1;
      entries = { ...body.data };

      return {};
    },
  };

  return { core, held: () => entries };
}

const numbered = (count: number, prefix: string): string[] => [...Array(count).keys()].map((index) => `visit-${prefix}${index}-token`);

const encoded = (value: string): string => Buffer.from(value, "utf8").toString("base64");

describe("KubeSecretKeyWriter, mutations of one Secret at once", () => {
  it("lands twenty concurrent setKey calls for different keys, none rejected", async () => {
    const api = staleRefusingCore();
    const writer = new KubeSecretKeyWriter("floor-agents", () => api.core);
    const keys = numbered(20, "v");

    const outcomes = await Promise.allSettled(keys.map((key) => writer.setKey("agent-secrets", key, key)));

    expect({ rejected: outcomes.filter((outcome) => outcome.status === "rejected").length, held: api.held() }).toEqual({
      rejected: 0,
      held: Object.fromEntries(keys.map((key) => [key, encoded(key)])),
    });
  });

  it("lands the concurrent writes of two writers of the same Secret", async () => {
    const api = staleRefusingCore();
    const keys = numbered(20, "v");

    const outcomes = await Promise.allSettled(
      keys.map((key) => new KubeSecretKeyWriter("floor-agents", () => api.core).setKey("agent-secrets", key, key)),
    );

    expect({ rejected: outcomes.filter((outcome) => outcome.status === "rejected").length, held: Object.keys(api.held()).length }).toEqual({ rejected: 0, held: 20 });
  });

  it("lands a concurrent set, delete and prefix removal on the same Secret", async () => {
    const api = staleRefusingCore({ "visit-v1-token": "b2xk", "visit-v1-gateway-token.search": "b2xk", "visit-v2-token": "a2VlcA==" });
    const writer = new KubeSecretKeyWriter("floor-agents", () => api.core);

    const sets = numbered(8, "n").map((key) => writer.setKey("agent-secrets", key, "new"));

    await Promise.all([
      ...sets,
      writer.deleteKey("agent-secrets", "visit-v1-token"),
      writer.replaceKeys("agent-secrets", "visit-v1-gateway-token.", {}),
    ]);

    expect(api.held()).toEqual({
      "visit-v2-token": "a2VlcA==",
      ...Object.fromEntries(numbered(8, "n").map((key) => [key, encoded("new")])),
    });
  });

  it("runs the mutations queued behind one that fails", async () => {
    const api = staleRefusingCore();
    let refuse = true;
    const core: SecretClient = {
      readNamespacedSecret: (args) => api.core.readNamespacedSecret(args),
      replaceNamespacedSecret: (args) => {
        if (refuse) {
          refuse = false;

          return Promise.reject({ code: 403 });
        }

        return api.core.replaceNamespacedSecret(args);
      },
    };
    const writer = new KubeSecretKeyWriter("floor-agents", () => core);

    const outcomes = await Promise.allSettled([
      writer.setKey("agent-secrets", "refused", "v"),
      writer.setKey("agent-secrets", "second", "v"),
      writer.deleteKey("agent-secrets", "absent"),
      writer.setKey("agent-secrets", "third", "v"),
    ]);

    expect({ outcomes: outcomes.map((outcome) => outcome.status), held: api.held() }).toEqual({
      outcomes: ["rejected", "fulfilled", "fulfilled", "fulfilled"],
      held: { second: encoded("v"), third: encoded("v") },
    });
  });

  it("does not hold a mutation of one Secret behind another Secret's", async () => {
    const api = staleRefusingCore();
    let release: () => void = () => undefined;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    const core: SecretClient = {
      readNamespacedSecret: async (args) => {
        if (args.name === "slow-secret") await blocked;

        return api.core.readNamespacedSecret(args);
      },
      replaceNamespacedSecret: (args) => api.core.replaceNamespacedSecret(args),
    };
    const writer = new KubeSecretKeyWriter("floor-agents", () => core);
    const slow = writer.setKey("slow-secret", "a", "v");

    await writer.setKey("agent-secrets", "b", "v");
    const heldBeforeRelease = Object.keys(api.held());

    release();
    await slow;

    expect(heldBeforeRelease).toEqual(["b"]);
  });
});
