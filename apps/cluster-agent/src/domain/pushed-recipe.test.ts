import { describe, expect, it } from "vitest";
import type { AgentDefinitionBody, AgentRecipes } from "@re-cinq/floor-contracts";
import { buildRecipe, type Recipe } from "./agent-triple.js";
import { modelSecretKeyFor } from "./model-secret.js";
import { BODY_ANNOTATION, DEFINITION_LABEL, HASH_ANNOTATION, PUSHED_AT_ANNOTATION, VARIANT_ANNOTATION, heldBody, pushedRecipes, type HeldRecipe } from "./pushed-recipe.js";

const BODY: AgentDefinitionBody = {
  settings: { model: "claude-sonnet-4-6", prompt: "Review the change.", image: "agent:1", timeoutMinutes: 30 },
  variants: { "github.com/re-cinq/otto": { model: "gemini-3.1-pro-preview" } },
};

const RECIPES: AgentRecipes<AgentDefinitionBody> = {
  id: "reviewer",
  hash: "h1",
  body: BODY,
  floorBaseUrl: "http://floor",
  recipes: [
    { variant: null, settings: { model: "claude-sonnet-4-6", prompt: "Review the change.", image: "agent:1", timeoutMinutes: 30 } },
    { variant: "github.com/re-cinq/otto", settings: { model: "gemini-3.1-pro-preview", prompt: "Review the change.", image: "agent:1", timeoutMinutes: 30 } },
  ],
};

const PUSHED_AT = new Date("2026-12-01T10:00:00Z");

function held(variant: string | null, spec: Partial<HeldRecipe["spec"]> = {}, pushedAt = "2026-11-01T12:00:00Z"): HeldRecipe {
  const [base, otto] = RECIPES.recipes;
  const { settings } = (variant ? otto : base)!;

  return {
    hash: "h1",
    variant,
    body: BODY,
    pushedAt,
    spec: { model: settings.model, prompt: settings.prompt, image: settings.image, timeoutMinutes: settings.timeoutMinutes, ...spec },
  };
}

describe("pushedRecipes", () => {
  it("names each variant's recipe as a visit with the same settings would", () => {
    const names = pushedRecipes(RECIPES, { pushedAt: PUSHED_AT }).map((recipe) => recipe.name);

    expect(names).toEqual(RECIPES.recipes.map((recipe) => buildRecipe({ settings: recipe.settings, floorBaseUrl: "http://floor", modelSecretKey: modelSecretKeyFor(recipe.settings.model) }).name));
  });

  it("names, for a server that asks for a gateway token, a key no visit writes, so a pod of the pushed recipe never calls it with no token", () => {
    const search = { name: "search", transport: "http" as const, url: "http://search.test/mcp", visitToken: { audience: "search", scopes: ["context:read"] } };
    const settings = { ...BODY.settings, mcpServers: [search] };
    const [{ agentDefinition }] = pushedRecipes({ ...RECIPES, recipes: [{ variant: null, settings }] }, { pushedAt: PUSHED_AT }) as [Recipe];
    const resources = agentDefinition.spec?.resources;

    expect(resources?.mcp_servers).toEqual([{ name: "search", transport: "http", url: "http://search.test/mcp", headers_secret: "no-visit-gateway-token.search" }]);
  });

  it("labels the otto variant's AgentDefinition with reviewer and annotates its version, variant, body and push at 10:00", () => {
    const otto = pushedRecipes(RECIPES, { pushedAt: PUSHED_AT })[1]!;

    expect(otto.agentDefinition.metadata).toMatchObject({
      labels: { [DEFINITION_LABEL]: "reviewer" },
      annotations: { [HASH_ANNOTATION]: "h1", [VARIANT_ANNOTATION]: "github.com/re-cinq/otto", [BODY_ANNOTATION]: JSON.stringify(BODY), [PUSHED_AT_ANNOTATION]: "2026-12-01T10:00:00.000Z" },
    });
  });
});

describe("pushedRecipes with a model fallback", () => {
  const settings = { ...BODY.settings, model: "claude-sonnet-5", modelFallback: "gemini-3.1-flash-lite" };
  const withFallback: AgentRecipes<AgentDefinitionBody> = { ...RECIPES, recipes: [{ variant: null, settings }] };

  function secretsOf(overrides: Record<string, string>): unknown {
    const [{ agentDefinition }] = pushedRecipes(withFallback, { modelSecretKeys: overrides, pushedAt: PUSHED_AT }) as [Recipe];
    const resources = agentDefinition.spec?.resources;

    return resources?.secrets;
  }

  it("names ANTHROPIC_API_KEY and GEMINI_API_KEY for claude-sonnet-5 falling back to gemini-3.1-flash-lite", () => {
    expect(secretsOf({})).toEqual([
      { name: "ANTHROPIC_API_KEY", ref: "ANTHROPIC_API_KEY" },
      { name: "GEMINI_API_KEY", ref: "GEMINI_API_KEY" },
    ]);
  });

  it("names GOOGLE_API_KEY for the gemini fallback when the cluster overrides the gemini family", () => {
    expect(secretsOf({ gemini: "GOOGLE_API_KEY" })).toEqual([
      { name: "ANTHROPIC_API_KEY", ref: "ANTHROPIC_API_KEY" },
      { name: "GOOGLE_API_KEY", ref: "GOOGLE_API_KEY" },
    ]);
  });
});

describe("heldBody", () => {
  it("puts a fallback model edited in kube into settings", () => {
    const pushed = { ...BODY.settings, modelFallback: "gemini-3.1-flash-lite" };
    const recipe = { ...held(null, { modelFallback: "claude-haiku-4-5" }), body: { settings: pushed } };

    expect(heldBody([recipe])?.settings.modelFallback).toBe("claude-haiku-4-5");
  });

  it("answers the pushed body unchanged when kube holds what was pushed", () => {
    expect(heldBody([held(null), held("github.com/re-cinq/otto")])).toEqual(BODY);
  });

  it("puts a prompt edited on the base recipe into settings", () => {
    const body = heldBody([held(null, { prompt: "Review the change, line by line." }), held("github.com/re-cinq/otto")]);

    expect(body?.settings.prompt).toBe("Review the change, line by line.");
  });

  it("puts an image edited on the otto recipe into otto's variant only", () => {
    const body = heldBody([held(null), held("github.com/re-cinq/otto", { image: "agent:2" })]);

    expect(body).toEqual({ ...BODY, variants: { "github.com/re-cinq/otto": { model: "gemini-3.1-pro-preview", image: "agent:2" } } });
  });

  it("reads the newest pushed version when an older one is still in kube", () => {
    const newer = { ...held(null, { prompt: "Newer." }, "2026-11-01T13:00:00Z"), hash: "h2", body: { settings: { ...BODY.settings, prompt: "Newer." } } };

    expect(heldBody([held(null), newer])).toEqual({ settings: { ...BODY.settings, prompt: "Newer." } });
  });

  it("answers null when kube holds no recipe of the definition", () => {
    expect(heldBody([])).toBeNull();
  });
});
