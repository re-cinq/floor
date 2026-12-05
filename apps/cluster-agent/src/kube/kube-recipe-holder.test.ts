import { describe, expect, it, vi } from "vitest";
import type { AgentDefinitionBody } from "@re-cinq/floor-contracts";
import { heldBody, type HeldRecipe } from "../domain/pushed-recipe.js";
import { fakeResources } from "../claim-loop.fixtures.js";
import { KubeRecipeHolder } from "./kube-recipe-holder.js";

describe("KubeRecipeHolder heldBodyOf", () => {
  it("returns the body of what kube holds of def-1", async () => {
    const body: AgentDefinitionBody = { settings: { model: "claude-sonnet-4-6", prompt: "Review the change.", image: "agent:1", timeoutMinutes: 30 } };
    const held: HeldRecipe[] = [{ hash: "h1", variant: null, body, createdAt: "2026-12-01T10:00:00Z", spec: { prompt: "Edited in the cluster." } }];
    const heldRecipes = vi.fn(() => Promise.resolve(held));
    const holder = new KubeRecipeHolder({ resources: fakeResources({ heldRecipes }) });

    expect(await holder.heldBodyOf("def-1")).toEqual(heldBody(held));
  });

  it("returns null when kube holds nothing of def-1", async () => {
    const holder = new KubeRecipeHolder({ resources: fakeResources() });

    expect(await holder.heldBodyOf("def-1")).toBeNull();
  });
});
