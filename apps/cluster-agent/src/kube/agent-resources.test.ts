import { describe, expect, it, vi } from "vitest";
import type { CustomObjectsApi } from "@kubernetes/client-node";
import { KubeAgentResourcesApi } from "./agent-resources.js";
import type { AgentTriple } from "../domain/agent-triple.js";

const triple: AgentTriple = {
  station: { metadata: { name: "floor-v1" }, spec: { agentDefRef: "floor-v1", template: {} } },
  agentDefinition: { metadata: { name: "floor-v1" }, spec: { prompt: "hi" } },
  agent: { metadata: { name: "floor-v1" }, spec: { stationRef: "floor-v1" } },
} as unknown as AgentTriple;

function fakeApi(overrides: Partial<CustomObjectsApi> = {}): CustomObjectsApi {
  return {
    createNamespacedCustomObject: vi.fn(() => Promise.resolve({})),
    deleteNamespacedCustomObject: vi.fn(() => Promise.resolve({})),
    ...overrides,
  } as unknown as CustomObjectsApi;
}

function recordingApi() {
  const created: { plural: string; fieldValidation?: string }[] = [];
  const create = vi.fn((args: { plural: string; fieldValidation?: string }) => {
    created.push(args);

    return Promise.resolve({});
  });

  return { api: fakeApi({ createNamespacedCustomObject: create as unknown as CustomObjectsApi["createNamespacedCustomObject"] }), created };
}

describe("KubeAgentResourcesApi.apply", () => {
  it("creates the Station, then the AgentDefinition, then the Agent, in that order", async () => {
    const calls: string[] = [];
    const api = fakeApi({
      createNamespacedCustomObject: vi.fn((args: { plural: string }) => {
        calls.push(args.plural);

        return Promise.resolve({});
      }) as CustomObjectsApi["createNamespacedCustomObject"],
    });

    await new KubeAgentResourcesApi(() => api, "floor-agents").apply(triple);

    expect(calls).toEqual(["stations", "agentdefinitions", "agents"]);
  });

  it("creates an Agent that names secrets with strict field validation, so an apiserver whose CRD has no secret field refuses it", async () => {
    const { api, created } = recordingApi();
    const agent = { metadata: { name: "floor-v1" }, spec: { stationRef: "floor-v1", secrets: [{ name: "NPM_TOKEN", ref: "npm-token", secret: "agent-secrets-acme-shop-c566806a55dcd4dd" }] } };

    await new KubeAgentResourcesApi(() => api, "floor-agents").apply({ ...triple, agent } as unknown as AgentTriple);

    expect(created.map((args) => [args.plural, args.fieldValidation])).toEqual([
      ["stations", undefined],
      ["agentdefinitions", undefined],
      ["agents", "Strict"],
    ]);
  });

  it("creates an Agent that names no secret without strict field validation", async () => {
    const { api, created } = recordingApi();

    await new KubeAgentResourcesApi(() => api, "floor-agents").apply(triple);

    expect(created.map((args) => args.fieldValidation)).toEqual([undefined, undefined, undefined]);
  });

  it("reports created:true when the apiserver accepts every resource", async () => {
    const result = await new KubeAgentResourcesApi(() => fakeApi(), "floor-agents").apply(triple);

    expect(result).toEqual({ name: "floor-v1", created: true });
  });

  it("reports created:false for a 409 on the Agent, so a redelivered dispatch is idempotent", async () => {
    const api = fakeApi({
      createNamespacedCustomObject: vi
        .fn()
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({})
        .mockRejectedValueOnce({ code: 409 }) as CustomObjectsApi["createNamespacedCustomObject"],
    });

    const result = await new KubeAgentResourcesApi(() => api, "floor-agents").apply(triple);

    expect(result).toEqual({ name: "floor-v1", created: false });
  });

  it("rethrows a 403, which means the Role is missing rather than the CR present", async () => {
    const api = fakeApi({
      createNamespacedCustomObject: vi
        .fn()
        .mockRejectedValueOnce({ code: 403 }) as CustomObjectsApi["createNamespacedCustomObject"],
    });

    await expect(
      new KubeAgentResourcesApi(() => api, "floor-agents").apply(triple),
    ).rejects.toMatchObject({ code: 403 });
  });
});

describe("KubeAgentResourcesApi.delete", () => {
  it("reports deleted:true when the apiserver removes the Agent", async () => {
    const result = await new KubeAgentResourcesApi(() => fakeApi(), "floor-agents").delete("floor-v1");

    expect(result).toEqual({ name: "floor-v1", deleted: true });
  });

  it("deletes the visit's Agent only, leaving its recipe to the other visits that run it", async () => {
    const calls: string[] = [];
    const api = fakeApi({
      deleteNamespacedCustomObject: vi.fn((args: { plural: string; name: string }) => {
        calls.push(`${args.plural}/${args.name}`);

        return Promise.resolve({});
      }) as CustomObjectsApi["deleteNamespacedCustomObject"],
    });

    await new KubeAgentResourcesApi(() => api, "floor-agents").delete("floor-v1");

    expect(calls).toEqual(["agents/floor-v1"]);
  });

  it("reports deleted:false when the Agent was already gone (a redelivered abort)", async () => {
    const api = fakeApi({
      deleteNamespacedCustomObject: vi.fn(() =>
        Promise.reject({ code: 404 }),
      ) as CustomObjectsApi["deleteNamespacedCustomObject"],
    });

    const result = await new KubeAgentResourcesApi(() => api, "floor-agents").delete("floor-v1");

    expect(result).toEqual({ name: "floor-v1", deleted: false });
  });

  it("rethrows a non-404 failure", async () => {
    const api = fakeApi({
      deleteNamespacedCustomObject: vi.fn(() =>
        Promise.reject({ code: 500 }),
      ) as CustomObjectsApi["deleteNamespacedCustomObject"],
    });

    await expect(
      new KubeAgentResourcesApi(() => api, "floor-agents").delete("floor-v1"),
    ).rejects.toMatchObject({ code: 500 });
  });
});

function listingApi(byKind: Record<string, unknown[]>, deleted: string[]): CustomObjectsApi {
  return fakeApi({
    listNamespacedCustomObject: vi.fn((args: { plural: string }) => Promise.resolve({ items: byKind[args.plural] })) as CustomObjectsApi["listNamespacedCustomObject"],
    deleteNamespacedCustomObject: vi.fn((args: { plural: string; name: string }) => {
      deleted.push(`${args.plural}/${args.name}`);

      return Promise.resolve({});
    }) as CustomObjectsApi["deleteNamespacedCustomObject"],
  });
}

describe("KubeAgentResourcesApi.sweep", () => {
  const listed: Record<string, unknown[]> = {
    agents: [{ metadata: { name: "floor-v2" }, spec: { stationRef: "floor-aaaaaaaaaaaa" } }],
    stations: [
      { metadata: { name: "floor-aaaaaaaaaaaa", creationTimestamp: "2026-10-30T10:00:00Z", labels: { "floor.re-cinq.com/recipe": "true" } }, spec: { agentDefRef: "floor-aaaaaaaaaaaa" } },
      { metadata: { name: "floor-bbbbbbbbbbbb", creationTimestamp: "2026-10-30T10:00:00Z", labels: { "floor.re-cinq.com/recipe": "true" } }, spec: { agentDefRef: "floor-bbbbbbbbbbbb" } },
    ],
    agentdefinitions: [
      { metadata: { name: "floor-aaaaaaaaaaaa", creationTimestamp: "2026-10-30T10:00:00Z", labels: { "floor.re-cinq.com/recipe": "true" } } },
      { metadata: { name: "floor-bbbbbbbbbbbb", creationTimestamp: "2026-10-30T10:00:00Z", labels: { "floor.re-cinq.com/recipe": "true" } } },
    ],
  };

  it("deletes the Station and AgentDefinition floor-bbbbbbbbbbbb no Agent runs, and keeps floor-aaaaaaaaaaaa", async () => {
    const deleted: string[] = [];
    const api = listingApi(listed, deleted);

    const removed = await new KubeAgentResourcesApi(() => api, "floor-agents").sweep(new Date("2026-10-30T12:00:00Z"));

    expect({ removed, deleted: deleted.sort() }).toEqual({
      removed: { agents: [], stations: ["floor-bbbbbbbbbbbb"], definitions: ["floor-bbbbbbbbbbbb"] },
      deleted: ["agentdefinitions/floor-bbbbbbbbbbbb", "stations/floor-bbbbbbbbbbbb"],
    });
  });

  it("deletes visit Agent floor-0b0e7a32-… finished on 2026-10-02 and, in the same sweep, the recipe only it ran", async () => {
    const visit = "floor-0b0e7a32-5c55-4e2e-9a64-0f4e6f1d2c3b";
    const deleted: string[] = [];
    const byKind: Record<string, unknown[]> = {
      agents: [{ metadata: { name: visit, creationTimestamp: "2026-10-02T11:07:05Z" }, spec: { stationRef: "floor-cccccccccccc" }, status: { phase: "Succeeded" } }],
      stations: [{ metadata: { name: "floor-cccccccccccc", creationTimestamp: "2026-10-02T11:07:05Z", labels: { "floor.re-cinq.com/recipe": "true" } }, spec: { agentDefRef: "floor-cccccccccccc" } }],
      agentdefinitions: [{ metadata: { name: "floor-cccccccccccc", creationTimestamp: "2026-10-02T11:07:05Z", labels: { "floor.re-cinq.com/recipe": "true" } } }],
    };
    const api = listingApi(byKind, deleted);

    await new KubeAgentResourcesApi(() => api, "floor-agents").sweep(new Date("2026-10-30T12:00:00Z"));

    expect(deleted).toEqual([`agents/${visit}`, "stations/floor-cccccccccccc", "agentdefinitions/floor-cccccccccccc"]);
  });
});

describe("KubeAgentResourcesApi.agents", () => {
  it("lists each Agent with its phase and the time its status says it completed", async () => {
    const byKind = {
      agents: [
        { metadata: { name: "floor-0b0e7a32-5c55-4e2e-9a64-0f4e6f1d2c3b", creationTimestamp: "2026-11-28T11:00:00Z" }, status: { phase: "Succeeded", completedAt: "2026-11-28T11:20:00Z" } },
        { metadata: { name: "floor-1c1f8b43-6d66-4f3f-8b75-1a5f7a2e3d4c", creationTimestamp: "2026-11-28T11:30:00Z" }, status: { phase: "Running" } },
      ],
    };

    const agents = await new KubeAgentResourcesApi(() => listingApi(byKind, []), "floor-agents").agents();

    expect(agents).toEqual([
      { name: "floor-0b0e7a32-5c55-4e2e-9a64-0f4e6f1d2c3b", phase: "Succeeded", createdAt: "2026-11-28T11:00:00Z", completedAt: "2026-11-28T11:20:00Z" },
      { name: "floor-1c1f8b43-6d66-4f3f-8b75-1a5f7a2e3d4c", phase: "Running", createdAt: "2026-11-28T11:30:00Z", completedAt: undefined },
    ]);
  });

  it("lists an Agent whose status has failureReason DeadlineExceeded and exitCode 137 with both", async () => {
    const failureReason = "DeadlineExceeded: Job was active longer than specified deadline";
    const byKind = { agents: [{ metadata: { name: "floor-0b0e7a32-5c55-4e2e-9a64-0f4e6f1d2c3b" }, status: { phase: "Failed", failureReason, exitCode: 137 } }] };

    const agents = await new KubeAgentResourcesApi(() => listingApi(byKind, []), "floor-agents").agents();

    expect(agents).toMatchObject([{ phase: "Failed", failureReason, exitCode: 137 }]);
  });
});

describe("KubeAgentResourcesApi.heldRecipes", () => {
  it("reads the fallback model gemini-3.1-pro-preview from the listed AgentDefinition's spec.modelFallback", async () => {
    const byKind = {
      stations: [{ metadata: { name: "floor-cccccccccccc" }, spec: { agentDefRef: "floor-cccccccccccc" } }],
      agentdefinitions: [
        { metadata: { name: "floor-cccccccccccc" }, spec: { model: "claude-sonnet-5-5", modelFallback: "gemini-3.1-pro-preview", prompt: "Review." } },
      ],
    };

    const [held] = await new KubeAgentResourcesApi(() => listingApi(byKind, []), "floor-agents").heldRecipes("reviewer");

    expect(held.spec).toMatchObject({ model: "claude-sonnet-5-5", modelFallback: "gemini-3.1-pro-preview", prompt: "Review." });
  });
});
