import { describe, expect, it, vi } from "vitest";
import type { AgentDefinitionBody, AgentRecipes } from "@re-cinq/floor-contracts";
import { heldBody, type HeldRecipe } from "../domain/pushed-recipe.js";
import { fakeResources } from "../claim-loop.fixtures.js";
import { KubeAgentResourcesApi } from "./agent-resources.js";
import { memoryCustomObjects } from "./custom-objects.fixtures.js";
import { KubeRecipeHolder } from "./kube-recipe-holder.js";

describe("KubeRecipeHolder heldBodyOf", () => {
  it("returns the body of what kube holds of def-1", async () => {
    const body: AgentDefinitionBody = { settings: { model: "claude-sonnet-4-6", prompt: "Review the change.", image: "agent:1", timeoutMinutes: 30 } };
    const held: HeldRecipe[] = [{ hash: "h1", variant: null, body, pushedAt: "2026-12-01T10:00:00Z", spec: { prompt: "Edited in the cluster." } }];
    const heldRecipes = vi.fn(() => Promise.resolve(held));
    const holder = new KubeRecipeHolder({ resources: fakeResources({ heldRecipes }) });

    expect(await holder.heldBodyOf("def-1")).toEqual(heldBody(held));
  });

  it("returns null when kube holds nothing of def-1", async () => {
    const holder = new KubeRecipeHolder({ resources: fakeResources() });

    expect(await holder.heldBodyOf("def-1")).toBeNull();
  });
});

function reviewer(hash: string, prompt: string): AgentRecipes<AgentDefinitionBody> {
  const settings = { model: "claude-sonnet-4-6", prompt, image: "agent:1", timeoutMinutes: 30 };

  return { id: "reviewer", hash, body: { settings }, floorBaseUrl: "http://floor", recipes: [{ variant: null, settings }] };
}

const VERSION_1 = reviewer("h1", "Review the change.");
const VERSION_2 = reviewer("h2", "Review the change twice.");

async function putBackToVersion1() {
  let time = new Date("2026-12-01T10:00:00.000Z");
  const now = () => time;

  const passMinutes = (minutes: number) => {
    time = new Date(time.getTime() + minutes * 60_000);
  };

  const api = memoryCustomObjects(now);
  const resources = new KubeAgentResourcesApi(() => api, "floor-agents");
  const holder = new KubeRecipeHolder({ resources, now });

  await holder.hold(VERSION_1);
  passMinutes(1);
  await holder.hold(VERSION_2);
  passMinutes(1);
  const lastHeld = await holder.hold(VERSION_1);

  return { holder, resources, lastHeld, now, passMinutes };
}

describe("KubeRecipeHolder put back to an earlier version", () => {
  it("returns version 1's body when reviewer is held at version 1, 2, then 1 again", async () => {
    const { lastHeld } = await putBackToVersion1();

    expect(lastHeld).toEqual(VERSION_1.body);
  });

  it("keeps only version 1's recipe when swept 11 minutes after version 1, 2, then 1 again", async () => {
    const { holder, resources, now, passMinutes } = await putBackToVersion1();

    passMinutes(11);
    await holder.sweep(now());
    const held = await resources.heldRecipes("reviewer");

    expect(held.map((recipe) => recipe.hash)).toEqual(["h1"]);
  });
});
