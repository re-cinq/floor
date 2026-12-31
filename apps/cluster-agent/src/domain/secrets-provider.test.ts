import { describe, expect, it } from "vitest";
import { LaunchRefused } from "@floor/agent-runner";
import { kubernetesSecretsProvider } from "./secrets-provider.js";

const SHOP_SECRET = "agent-secrets-acme-shop-c566806a55dcd4dd";
const NPM_TOKEN = { name: "NPM_TOKEN", ref: "npm-token" };

describe("kubernetesSecretsProvider", () => {
  it("points NPM_TOKEN at the key npm-token of the repository's Secret, reading no value itself", async () => {
    const provided = await kubernetesSecretsProvider.provide({ visitId: "abc-123", repositorySecret: SHOP_SECRET, secrets: [NPM_TOKEN] });

    expect(provided).toEqual([{ name: "NPM_TOKEN", ref: "npm-token", secret: SHOP_SECRET }]);
  });

  it("provides nothing for a visit whose definition names no secrets, whether or not it has a repository", async () => {
    const provided = await Promise.all([
      kubernetesSecretsProvider.provide({ visitId: "abc-123", repositorySecret: SHOP_SECRET, secrets: [] }),
      kubernetesSecretsProvider.provide({ visitId: "abc-123", repositorySecret: undefined, secrets: [] }),
    ]);

    expect(provided).toEqual([[], []]);
  });

  it("refuses secrets with no Secret of a repository to read them from, naming the first", async () => {
    const refusal = kubernetesSecretsProvider.provide({ visitId: "abc-123", repositorySecret: undefined, secrets: [NPM_TOKEN] });

    await expect(refusal).rejects.toThrow('station run "abc-123" names the secret "NPM_TOKEN", and its brief names no Secret of a repository to read it from');
  });

  it("rejects NPM_TOKEN with no Secret of a repository with a LaunchRefused", async () => {
    const refusal = kubernetesSecretsProvider.provide({ visitId: "abc-123", repositorySecret: undefined, secrets: [NPM_TOKEN] });

    await expect(refusal).rejects.toBeInstanceOf(LaunchRefused);
  });
});
