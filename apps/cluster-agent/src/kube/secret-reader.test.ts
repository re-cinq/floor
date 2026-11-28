import { describe, expect, it, vi } from "vitest";
import { KubeSecretKeyReader } from "./secret-reader.js";

describe("KubeSecretKeyReader.readKeys", () => {
  it("reads the named Secret in its namespace and decodes each key", async () => {
    const readNamespacedSecret = vi.fn(() => Promise.resolve({ data: { "visit-v1-token": Buffer.from("Authorization: Bearer abc").toString("base64") } }));

    const keys = await new KubeSecretKeyReader("floor-agents", () => ({ readNamespacedSecret })).readKeys("agent-secrets");

    expect({ keys, asked: readNamespacedSecret.mock.lastCall }).toEqual({
      keys: { "visit-v1-token": "Authorization: Bearer abc" },
      asked: [{ name: "agent-secrets", namespace: "floor-agents" }],
    });
  });

  it("reads a Secret with no data as no keys", async () => {
    const reader = new KubeSecretKeyReader("floor-agents", () => ({ readNamespacedSecret: () => Promise.resolve({}) }));

    expect(await reader.readKeys("agent-secrets")).toEqual({});
  });
});
