import { describe, expect, it } from "vitest";
import { repositorySecretName } from "./repository-secret.js";

describe("repositorySecretName", () => {
  it("names github.com/acme/shop's Secret after its owner and name, and 16 hex characters of the sha256 of the whole", () => {
    expect(repositorySecretName("github.com/acme/shop")).toBe("agent-secrets-acme-shop-c566806a55dcd4dd");
  });

  it("gives GitHub.com/Acme/Shop the Secret of github.com/acme/shop, a host telling no two casings apart", () => {
    expect(repositorySecretName("GitHub.com/Acme/Shop")).toBe(repositorySecretName("github.com/acme/shop"));
  });

  it("gives acme/my_shop and acme/my-shop a Secret each, though both read acme-my-shop", () => {
    const names = [repositorySecretName("github.com/acme/my_shop"), repositorySecretName("github.com/acme/my-shop")];

    expect({ readable: names.map((name) => name.slice(0, "agent-secrets-acme-my-shop-".length)), distinct: new Set(names).size }).toEqual({
      readable: ["agent-secrets-acme-my-shop-", "agent-secrets-acme-my-shop-"],
      distinct: 2,
    });
  });

  it("gives acme-my/shop and acme/my-shop a Secret each", () => {
    expect(repositorySecretName("github.com/acme-my/shop")).not.toBe(repositorySecretName("github.com/acme/my-shop"));
  });

  it("keeps a 100-character repository name within the 63 characters a Kubernetes label takes, ending in the hash", () => {
    const name = repositorySecretName(`github.com/acme/${"a".repeat(100)}`);

    expect({ length: name.length, shape: /^agent-secrets-acme-a+-[0-9a-f]{16}$/.test(name) }).toEqual({ length: 63, shape: true });
  });

  it("reads the whole of a repository named with no host or owner, shop", () => {
    expect(repositorySecretName("shop")).toMatch(/^agent-secrets-shop-[0-9a-f]{16}$/);
  });

  it("names a repository of dots and underscores alone by its hash, with nothing readable to add", () => {
    expect(repositorySecretName("github.com/_/._")).toMatch(/^agent-secrets-[0-9a-f]{16}$/);
  });
});
