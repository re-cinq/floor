import { describe, expect, it, vi } from "vitest";
import type { SubsystemVersions, VisitBrief } from "@re-cinq/floor-contracts";
import { LaunchRefused } from "@floor/agent-runner";
import { dispatchBrief } from "@floor/agent-runner/testing";
import { fakeResources, fakeSecrets } from "../claim-loop.fixtures.js";
import { memoryCustomObjects, metadataOf } from "./custom-objects.fixtures.js";
import { KubeAgentResourcesApi } from "./agent-resources.js";
import type { AgentTriple } from "../domain/agent-triple.js";
import type { ListedAgent } from "../domain/recipe-sweep.js";
import type { SecretsProvider } from "../domain/secrets-provider.js";
import { authorizationHeader, KubeLauncher, tokenSecretKey } from "./kube-launcher.js";

const VISIT = "0b0e7a32-5c55-4e2e-9a64-0f4e6f1d2c3b";

function launcherListing(agents: ListedAgent[], readKeys?: (secretName: string) => Promise<Record<string, string>>): KubeLauncher {
  return new KubeLauncher({ resources: fakeResources({ agents: () => Promise.resolve(agents) }), secrets: fakeSecrets(), secretName: "agent-secrets", readKeys });
}

function listed(given: Partial<ListedAgent> = {}): ListedAgent {
  return { name: `floor-${VISIT}`, phase: "Succeeded", createdAt: "2026-11-28T11:00:00Z", ...given };
}

const readSubsystem = () => Promise.resolve({ version: "0.23.0", clis: {} });

async function refusedLaunch(brief: VisitBrief, subsystem?: () => Promise<SubsystemVersions | null>) {
  const setKey = vi.fn(() => Promise.resolve());
  const apply = vi.fn(() => Promise.resolve({ name: "x", created: true }));
  const launcher = new KubeLauncher({ resources: fakeResources({ apply }), secrets: fakeSecrets({ setKey }), secretName: "agent-secrets", readSubsystem: subsystem });
  const error = await launcher.launch(VISIT, brief).catch((failure: Error) => failure.message);

  return { error, setKeys: setKey.mock.calls, applied: apply.mock.calls };
}

describe("KubeLauncher.launch", () => {
  it("rejects a brief with no settings and writes no secret key and no resource", async () => {
    expect(await refusedLaunch({ ...dispatchBrief, settings: null })).toEqual({
      error: `station run "${VISIT}" dispatched an agent with no settings, so there is no image to run`,
      setKeys: [],
      applied: [],
    });
  });
});

describe("KubeLauncher.launch for a definition that names secrets", () => {
  const settings = { ...dispatchBrief.settings!, secrets: [{ name: "NPM_TOKEN", ref: "npm-token" }] };

  it("applies an Agent that reads NPM_TOKEN from the Secret the brief names for the repository", async () => {
    const apply = vi.fn<(triple: AgentTriple) => Promise<{ name: string; created: boolean }>>(() => Promise.resolve({ name: "recipe", created: true }));
    const launcher = new KubeLauncher({ resources: fakeResources({ apply }), secrets: fakeSecrets(), secretName: "agent-secrets", readSubsystem });

    await launcher.launch(VISIT, { ...dispatchBrief, settings, repositorySecret: "agent-secrets-acme-shop-c566806a55dcd4dd" });

    const [[{ agent }]] = apply.mock.calls as [[AgentTriple]];

    expect(agent.spec?.secrets).toEqual([{ name: "NPM_TOKEN", ref: "npm-token", secret: "agent-secrets-acme-shop-c566806a55dcd4dd" }]);
  });

  it("applies an Agent with what its secrets provider answers, asked with the visit, the repository's Secret and the definition's secrets", async () => {
    const apply = vi.fn<(triple: AgentTriple) => Promise<{ name: string; created: boolean }>>(() => Promise.resolve({ name: "recipe", created: true }));
    const provide = vi.fn<SecretsProvider["provide"]>(() => Promise.resolve([{ name: "NPM_TOKEN", ref: "synced-npm-token", secret: "agent-secrets-synced" }]));
    const launcher = new KubeLauncher({ resources: fakeResources({ apply }), secrets: fakeSecrets(), secretName: "agent-secrets", secretsProvider: { provide }, readSubsystem });

    await launcher.launch(VISIT, { ...dispatchBrief, settings, repositorySecret: "agent-secrets-acme-shop-c566806a55dcd4dd" });

    const [[{ agent }]] = apply.mock.calls as [[AgentTriple]];

    expect({ asked: provide.mock.calls, secrets: agent.spec?.secrets }).toEqual({
      asked: [[{ visitId: VISIT, repositorySecret: "agent-secrets-acme-shop-c566806a55dcd4dd", secrets: settings.secrets }]],
      secrets: [{ name: "NPM_TOKEN", ref: "synced-npm-token", secret: "agent-secrets-synced" }],
    });
  });

  it("rejects a secret on a cluster that runs ai-agent-subsystem 0.22.0, and writes no secret key and no resource", async () => {
    const brief = { ...dispatchBrief, settings, repositorySecret: "agent-secrets-acme-shop-c566806a55dcd4dd" };

    expect(await refusedLaunch(brief, () => Promise.resolve({ version: "0.22.0", clis: {} }))).toEqual({
      error: `station run "${VISIT}" names the secret "NPM_TOKEN", and this cluster runs ai-agent-subsystem 0.22.0, which reads every secret from agent-secrets; a secret of a repository needs v0.23.0 or later`,
      setKeys: [],
      applied: [],
    });
  });

  it("rejects a secret when nothing reads the cluster's subsystem version", async () => {
    const brief = { ...dispatchBrief, settings, repositorySecret: "agent-secrets-acme-shop-c566806a55dcd4dd" };

    expect((await refusedLaunch(brief)).error).toBe(`station run "${VISIT}" names the secret "NPM_TOKEN", and this cluster's ai-agent-subsystem names no version, and one older than v0.23.0 reads every secret from agent-secrets`);
  });

  it("rejects a brief that names no Secret to read them from, and writes no secret key and no resource", async () => {
    expect(await refusedLaunch({ ...dispatchBrief, settings })).toEqual({
      error: `station run "${VISIT}" names the secret "NPM_TOKEN", and its brief names no Secret of a repository to read it from`,
      setKeys: [],
      applied: [],
    });
  });
});

const NAMED_SECRET = { secrets: [{ name: "NPM_TOKEN", ref: "npm-token" }] };
const SECRET_REPOSITORY = "agent-secrets-acme-shop-c566806a55dcd4dd";

function asking(name: string) {
  return { name, transport: "http" as const, url: "http://search.test/mcp", visitToken: { audience: "search", scopes: ["context:read"] } };
}

const lasting = [
  {
    refusal: "the secret NPM_TOKEN on ai-agent-subsystem 0.22.0",
    brief: { ...dispatchBrief, settings: { ...dispatchBrief.settings!, ...NAMED_SECRET }, repositorySecret: SECRET_REPOSITORY },
    subsystem: () => Promise.resolve({ version: "0.22.0", clis: {} }),
    message: `station run "${VISIT}" names the secret "NPM_TOKEN", and this cluster runs ai-agent-subsystem 0.22.0, which reads every secret from agent-secrets; a secret of a repository needs v0.23.0 or later`,
  },
  {
    refusal: "the secret NPM_TOKEN on a subsystem that names no version",
    brief: { ...dispatchBrief, settings: { ...dispatchBrief.settings!, ...NAMED_SECRET }, repositorySecret: SECRET_REPOSITORY },
    message: `station run "${VISIT}" names the secret "NPM_TOKEN", and this cluster's ai-agent-subsystem names no version, and one older than v0.23.0 reads every secret from agent-secrets`,
  },
  {
    refusal: "a brief with no settings",
    brief: { ...dispatchBrief, settings: null },
    message: `station run "${VISIT}" dispatched an agent with no settings, so there is no image to run`,
  },
  {
    refusal: "a gateway token for search that the brief lacks",
    brief: { ...dispatchBrief, settings: { ...dispatchBrief.settings!, mcpServers: [asking("search")] } },
    message: `MCP server "search" asks for a gateway token, and the brief of station run "${VISIT}" carries none for it, so no pod is started`,
  },
  {
    refusal: "servers my-search and my_search, which fold to one variable",
    brief: { ...dispatchBrief, settings: { ...dispatchBrief.settings!, mcpServers: [asking("my-search"), asking("my_search")] }, serverTokens: { "my-search": "jwt-1", my_search: "jwt-2" } },
    message: `MCP servers "my-search" and "my_search" both ask for a gateway token, and their names are too alike to keep the two tokens apart: rename one`,
  },
];

describe("KubeLauncher.launch refusing what no retry can change", () => {
  it.each(lasting)("rejects $refusal with a LaunchRefused", async ({ brief, subsystem, message }) => {
    const launcher = new KubeLauncher({ resources: fakeResources(), secrets: fakeSecrets(), secretName: "agent-secrets", readSubsystem: subsystem });

    const rejection = await launcher.launch(VISIT, brief).catch((failure: Error) => ({ refused: failure.constructor === LaunchRefused, message: failure.message }));

    expect(rejection).toEqual({ refused: true, message });
  });
});

describe("KubeLauncher.launch with a model fallback", () => {
  it("applies an AgentDefinition that mounts ANTHROPIC_API_KEY and GEMINI_API_KEY for claude-sonnet-5 falling back to gemini-3.1-flash-lite", async () => {
    const apply = vi.fn<(triple: AgentTriple) => Promise<{ name: string; created: boolean }>>(() => Promise.resolve({ name: "recipe", created: true }));
    const launcher = new KubeLauncher({ resources: fakeResources({ apply }), secrets: fakeSecrets(), secretName: "agent-secrets" });
    const settings = { ...dispatchBrief.settings!, model: "claude-sonnet-5", modelFallback: "gemini-3.1-flash-lite" };

    await launcher.launch(VISIT, { ...dispatchBrief, settings });

    const [[{ agentDefinition }]] = apply.mock.calls as [[AgentTriple]];
    const resources = agentDefinition.spec?.resources;

    expect(resources?.secrets).toEqual([
      { name: "ANTHROPIC_API_KEY", ref: "ANTHROPIC_API_KEY" },
      { name: "GEMINI_API_KEY", ref: "GEMINI_API_KEY" },
    ]);
  });
});

describe("KubeLauncher.abort", () => {
  it("deletes the Agent and resolves when the secret refuses both key deletions", async () => {
    const deleteAgent = vi.fn(() => Promise.resolve({ name: "x", deleted: true }));
    const secrets = fakeSecrets({
      deleteKey: () => Promise.reject(new Error("secret gone")),
      replaceKeys: () => Promise.reject(new Error("secret gone")),
    });
    const launcher = new KubeLauncher({ resources: fakeResources({ delete: deleteAgent }), secrets, secretName: "agent-secrets" });

    await launcher.abort(VISIT);

    expect(deleteAgent.mock.calls).toEqual([[`floor-${VISIT}`]]);
  });

  it("removes the Agent of a launched visit and leaves its Station and AgentDefinition", async () => {
    const api = memoryCustomObjects(() => new Date("2026-12-01T10:00:00Z"));
    const launcher = new KubeLauncher({ resources: new KubeAgentResourcesApi(() => api, "floor-agents"), secrets: fakeSecrets(), secretName: "agent-secrets" });

    await launcher.launch(VISIT, dispatchBrief);
    await launcher.abort(VISIT);
    const held = await Promise.all(["agents", "stations", "agentdefinitions"].map((plural) => metadataOf(api, plural)));

    expect(held.map((objects) => objects.length)).toEqual([0, 1, 1]);
  });
});

describe("KubeLauncher.ended", () => {
  it("resolves the token to null when the launcher has no readKeys", async () => {
    const ended = await launcherListing([listed()]).ended();

    expect(await Promise.all(ended.map((agent) => agent.token()))).toEqual([null]);
  });

  it("lists none for a finished Agent that is not a visit's, such as one a person started from a recipe", async () => {
    const ended = await launcherListing([listed({ name: "floor-aaaaaaaaaaaa" })]).ended();

    expect(ended).toEqual([]);
  });

  it("lists none for a Running Agent", async () => {
    const ended = await launcherListing([listed({ phase: "Running" })]).ended();

    expect(ended).toEqual([]);
  });

  it("lists a Succeeded visit Agent by its visit id, phase and completion time", async () => {
    const ended = await launcherListing([listed({ completedAt: "2026-11-28T11:30:00Z" })]).ended();

    expect(ended).toMatchObject([{ visitId: VISIT, phase: "Succeeded", completedAt: "2026-11-28T11:30:00Z" }]);
  });

  it("lists a Failed visit Agent with its failureReason BackoffLimitExceeded and exitCode 137", async () => {
    const ended = await launcherListing([listed({ phase: "Failed", failureReason: "BackoffLimitExceeded", exitCode: 137 })]).ended();

    expect(ended).toMatchObject([{ visitId: VISIT, phase: "Failed", failureReason: "BackoffLimitExceeded", exitCode: 137 }]);
  });

  it("reads the secret once for two tokens, and not before one is asked for", async () => {
    const otherVisit = "1c1f8b43-6d66-4f3f-8b75-1a5f7a2e3d4c";
    const keys = {
      [tokenSecretKey(VISIT)]: authorizationHeader("tok"),
      [tokenSecretKey(otherVisit)]: authorizationHeader("tok2"),
    };

    let reads = 0;

    const readKeys = () => {
      reads += 1;

      return Promise.resolve(keys);
    };

    const ended = await launcherListing([listed(), listed({ name: `floor-${otherVisit}` })], readKeys).ended();
    const readsBeforeAsking = reads;

    const tokens = await Promise.all(ended.map((agent) => agent.token()));

    expect({ readsBeforeAsking, tokens, reads }).toEqual({ readsBeforeAsking: 0, tokens: ["tok", "tok2"], reads: 1 });
  });

  it("reads token tok from the secret key of a finished visit Agent", async () => {
    const readKeys = () => Promise.resolve({ [tokenSecretKey(VISIT)]: authorizationHeader("tok") });
    const ended = await launcherListing([listed()], readKeys).ended();

    expect(await Promise.all(ended.map((agent) => agent.token()))).toEqual(["tok"]);
  });
});
