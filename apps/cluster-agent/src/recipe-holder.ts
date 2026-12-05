import type { AgentDefinitionBody, AgentRecipes } from "@re-cinq/floor-contracts";

/** What a cluster that holds recipes does with them, with nothing of the cluster's own types in its signature. */
export interface RecipeHolder {
  /** Makes the cluster hold these recipes; resolves to what it holds of the definition afterwards (the body the floor is told of), rejects when the latest is not held. */
  hold(recipes: AgentRecipes<AgentDefinitionBody>): Promise<AgentDefinitionBody | null>;
  /** Removes the recipes no running agent uses. */
  sweep(now: Date): Promise<void>;
}
