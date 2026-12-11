import { describe, it, expect } from "vitest";
import { buildAgentTriple, type AgentTriple } from "./agent-triple.js";
import { brief } from "./agent-triple.fixture.js";

function recipeSpecOf({ agentDefinition }: AgentTriple): AgentTriple["agentDefinition"]["spec"] {
  return agentDefinition.spec;
}

function recipeResources(triple: AgentTriple): NonNullable<AgentTriple["agentDefinition"]["spec"]>["resources"] {
  return recipeSpecOf(triple)?.resources;
}

function claudeWithGeminiFallback(): AgentTriple {
  const settings = { ...brief().settings, model: "claude-sonnet-5", modelFallback: "gemini-3.1-flash-lite" };

  return buildAgentTriple(brief({ settings }));
}

describe("buildAgentTriple with a model fallback", () => {
  it("carries the fallback model gemini-3.1-flash-lite onto the AgentDefinition's modelFallback", () => {
    expect(recipeSpecOf(claudeWithGeminiFallback())).toMatchObject({ model: "claude-sonnet-5", modelFallback: "gemini-3.1-flash-lite" });
  });

  it("mounts GEMINI_API_KEY beside ANTHROPIC_API_KEY for a gemini fallback on a claude model", () => {
    const triple = buildAgentTriple(brief({ modelSecretKey: "ANTHROPIC_API_KEY", fallbackSecretKey: "GEMINI_API_KEY" }));

    expect(recipeResources(triple)?.secrets).toEqual([
      { name: "ANTHROPIC_API_KEY", ref: "ANTHROPIC_API_KEY" },
      { name: "GEMINI_API_KEY", ref: "GEMINI_API_KEY" },
    ]);
  });

  it("lists ANTHROPIC_API_KEY once when the fallback model shares the model's secret key", () => {
    const triple = buildAgentTriple(brief({ modelSecretKey: "ANTHROPIC_API_KEY", fallbackSecretKey: "ANTHROPIC_API_KEY" }));

    expect(recipeResources(triple)?.secrets).toEqual([{ name: "ANTHROPIC_API_KEY", ref: "ANTHROPIC_API_KEY" }]);
  });

  it("trusts the workspace in the recipe's env for a gemini fallback on a claude model", () => {
    expect(recipeResources(claudeWithGeminiFallback())?.env).toContainEqual({ name: "GEMINI_CLI_TRUST_WORKSPACE", value: "true" });
  });
});
