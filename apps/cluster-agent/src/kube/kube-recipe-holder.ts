import type { AgentDefinitionBody, AgentRecipes } from "@re-cinq/floor-contracts";
import type { RecipeHolder } from "@floor/agent-runner";
import type { AgentResourcesApi } from "./agent-resources.js";
import type { KeyByFamily } from "../domain/model-secret.js";
import { heldBody, pushedRecipes } from "../domain/pushed-recipe.js";

export interface KubeRecipeHolderDeps {
  resources: AgentResourcesApi;
  /** The model secrets this cluster holds, by model family, where they differ from the usual API keys. */
  modelSecretKeys?: KeyByFamily;
  /** The MCP server whose gateway token a pod also sends the skills source; none when left out. */
  skillsTokenServer?: string;
  /** When a push is made; the real clock when left out. */
  now?: () => Date;
}

/** Holds recipes as kube resources. */
export class KubeRecipeHolder implements RecipeHolder {
  constructor(private readonly deps: KubeRecipeHolderDeps) {}

  async hold(recipes: AgentRecipes<AgentDefinitionBody>): Promise<AgentDefinitionBody | null> {
    const { resources, modelSecretKeys, skillsTokenServer, now = () => new Date() } = this.deps;

    for (const recipe of pushedRecipes(recipes, { modelSecretKeys, skillsTokenServer, pushedAt: now() })) {
      await resources.applyRecipe(recipe);
    }

    const held = await resources.heldRecipes(recipes.id);

    if (!held.some((recipe) => recipe.hash === recipes.hash)) throw new Error(`kube does not hold agent definition ${recipes.id} at ${recipes.hash}`);

    return heldBody(held);
  }

  async sweep(now: Date): Promise<void> {
    await this.deps.resources.sweep(now);
  }

  /** What kube holds of one agent definition now, a hand edit included. */
  async heldBodyOf(definitionId: string): Promise<AgentDefinitionBody | null> {
    return heldBody(await this.deps.resources.heldRecipes(definitionId));
  }
}
