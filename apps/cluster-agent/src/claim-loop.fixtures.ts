// The fake kube and secret writer every claim-loop test file drives the loop with, and one tick of it.
import { vi } from "vitest";
import { runClaimLoop, type AgentLauncher, type ClaimLoopDeps } from "@floor/agent-runner";
import { oneTickOnly, type FakeFloor } from "@floor/agent-runner/testing";
import { KubeRecipeHolder, type KubeRecipeHolderDeps } from "./kube/kube-recipe-holder.js";
import { DEFAULT_SECRET_NAME, KubeLauncher, type KubeLauncherDeps } from "./kube/kube-launcher.js";
import type { AgentResourcesApi } from "./kube/agent-resources.js";
import type { SecretKeyWriter } from "./kube/secret-writer.js";

export function fakeResources(overrides: Partial<AgentResourcesApi> = {}): AgentResourcesApi {
  return {
    apply: vi.fn(() => Promise.resolve({ name: "x", created: true })),
    delete: vi.fn(() => Promise.resolve({ name: "x", deleted: true })),
    sweep: vi.fn(() => Promise.resolve({ agents: [], stations: [], definitions: [] })),
    agents: vi.fn(() => Promise.resolve([])),
    applyRecipe: vi.fn(() => Promise.resolve()),
    heldRecipes: vi.fn(() => Promise.resolve([])),
    ...overrides,
  };
}

export function fakeSecrets(overrides: Partial<SecretKeyWriter> = {}): SecretKeyWriter {
  return {
    setKey: vi.fn(() => Promise.resolve()),
    deleteKey: vi.fn(() => Promise.resolve()),
    replaceKeys: vi.fn(() => Promise.resolve()),
    ...overrides,
  };
}

/** The loop's deps, with the Kubernetes launcher built over the given resources and secrets when no launcher is given. */
export type KubeLoopDeps = Omit<ClaimLoopDeps, "launcher" | "recipes"> & Omit<KubeRecipeHolderDeps, "now"> & {
  secrets: SecretKeyWriter;
  secretName?: string;
  readKeys?: KubeLauncherDeps["readKeys"];
  launcher?: AgentLauncher;
};

export function runKubeLoop({ secrets, secretName, readKeys, launcher, ...loop }: KubeLoopDeps): Promise<void> {
  const { resources, modelSecretKeys, ...rest } = loop;

  return runClaimLoop({
    ...rest,
    recipes: new KubeRecipeHolder({ resources, modelSecretKeys }),
    launcher: launcher ?? new KubeLauncher({ resources, secrets, secretName: secretName ?? DEFAULT_SECRET_NAME, modelSecretKeys, readKeys }),
  });
}

export async function runOneTick(floor: FakeFloor, rest: Omit<KubeLoopDeps, "floor" | "clusterId">): Promise<void> {
  await runKubeLoop({ clusterId: "east", ...rest, floor: floor.client, ...oneTickOnly() });
}
