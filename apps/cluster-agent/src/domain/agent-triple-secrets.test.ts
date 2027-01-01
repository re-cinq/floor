import { LaunchRefused } from "@floor/agent-runner";
import { describe, expect, it } from "vitest";
import { buildAgentTriple } from "./agent-triple.js";
import { brief } from "./agent-triple.fixture.js";

const SHOP_SECRET = "agent-secrets-acme-shop-c566806a55dcd4dd";
const WIDGETS_SECRET = "agent-secrets-acme-widgets-f60ecdb16e5e8e82";

function secretsBrief(secret: string) {
  return brief({ agentSecrets: [{ name: "NPM_TOKEN", ref: "npm-token", secret }] });
}

function recipeOf(secret: string) {
  const { metadata, spec } = buildAgentTriple(secretsBrief(secret)).agentDefinition;

  return { name: metadata?.name, secrets: spec?.resources?.secrets };
}

describe("buildAgentTriple, for a visit a secrets provider answered", () => {
  it("gives the Agent the secret NPM_TOKEN from the key npm-token of its repository's Secret", () => {
    const { spec } = buildAgentTriple(secretsBrief(SHOP_SECRET)).agent;

    expect(spec?.secrets).toEqual([{ name: "NPM_TOKEN", ref: "npm-token", secret: SHOP_SECRET }]);
  });

  it("keeps the secrets off the recipe, so visits of two repositories share the one their settings name", () => {
    const shop = recipeOf(SHOP_SECRET);

    expect({ shared: shop.name === recipeOf(WIDGETS_SECRET).name, recipeSecrets: shop.secrets }).toEqual({ shared: true, recipeSecrets: undefined });
  });

  it("gives the Agent no secrets when the provider answered none", () => {
    const withNone = buildAgentTriple(brief({ agentSecrets: [] })).agent;
    const unasked = buildAgentTriple(brief()).agent;

    expect([withNone.spec?.secrets, unasked.spec?.secrets]).toEqual([undefined, undefined]);
  });

  it("gives the Agent none of the definition's secrets that no provider answered, so nothing is read from agent-secrets by mistake", () => {
    const { settings } = brief();
    const { spec } = buildAgentTriple(brief({ settings: { ...settings, secrets: [{ name: "NPM_TOKEN", ref: "npm-token" }] } })).agent;

    expect(spec?.secrets).toBeUndefined();
  });
});

describe("buildAgentTriple for a gateway token nothing holds", () => {
  it("throws a LaunchRefused for a visit whose server search has no secret key", () => {
    const search = { name: "search", transport: "http" as const, url: "http://search.test/mcp", visitToken: { audience: "search", scopes: ["context:read"] } };
    const input = brief({ settings: { prompt: "p", image: "i", mcpServers: [search] } });

    expect(() => buildAgentTriple(input)).toThrow(LaunchRefused);
  });
});
