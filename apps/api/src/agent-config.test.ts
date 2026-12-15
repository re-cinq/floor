import { describe, expect, it } from "vitest";
import { dispatchSettings } from "./agent-config.js";

const SETTINGS = { prompt: "p", image: "img:1", timeoutMinutes: 5 };

describe("dispatchSettings", () => {
  it("carries an http server's X-API-Key header and the secret key it reads", () => {
    const search = { name: "search", transport: "http", url: "http://search.test/mcp", headers: [{ name: "X-API-Key", ref: "search-api-key" }] };

    expect(dispatchSettings({ ...SETTINGS, config: { mcp_servers: [search] } }).mcpServers).toEqual([search]);
  });

  it("carries a stdio server's API_KEY env var and the secret key it reads", () => {
    const files = { name: "files", transport: "stdio", command: "npx", args: ["-y", "files-mcp"], env: [{ name: "API_KEY", ref: "files-api-key" }] };

    expect(dispatchSettings({ ...SETTINGS, config: { mcp_servers: [files] } }).mcpServers).toEqual([files]);
  });

  it("carries what an http server's gateway token is for under the wire's name", () => {
    const search = { name: "search", transport: "http", url: "http://search.test/mcp", visit_token: { audience: "search", scopes: ["context:read"] } };

    expect(dispatchSettings({ ...SETTINGS, config: { mcp_servers: [search] } }).mcpServers).toEqual([{ name: "search", transport: "http", url: "http://search.test/mcp", visitToken: { audience: "search", scopes: ["context:read"] } }]);
  });

  it("refuses a header with no secret key, naming it", () => {
    const search = { name: "search", transport: "http", url: "http://search.test/mcp", headers: [{ name: "X-API-Key" }] };

    expect(() => dispatchSettings({ ...SETTINGS, config: { mcp_servers: [search] } })).toThrow(/mcp_servers\.0\.headers\.0\.ref/);
  });

  it("carries the secret NPM_TOKEN and the key it reads", () => {
    const secrets = [{ name: "NPM_TOKEN", ref: "npm-token" }];

    expect(dispatchSettings({ ...SETTINGS, config: { secrets } }).secrets).toEqual(secrets);
  });

  it("refuses a secret whose name is no environment variable name, naming it", () => {
    expect(() => dispatchSettings({ ...SETTINGS, config: { secrets: [{ name: "NPM-TOKEN", ref: "npm-token" }] } })).toThrow(/secrets\.0\.name/);
  });

  it("refuses a secret with no key, naming it", () => {
    expect(() => dispatchSettings({ ...SETTINGS, config: { secrets: [{ name: "NPM_TOKEN" }] } })).toThrow(/secrets\.0\.ref/);
  });

  it("refuses a secret that names its own Secret, the floor alone naming it", () => {
    const secrets = [{ name: "NPM_TOKEN", ref: "npm-token", secret: "agent-secrets" }];

    expect(() => dispatchSettings({ ...SETTINGS, config: { secrets } })).toThrow(/secrets\.0/);
  });

  it("refuses two secrets of one name, naming the second", () => {
    const secrets = [{ name: "NPM_TOKEN", ref: "npm-token" }, { name: "NPM_TOKEN", ref: "other" }];

    expect(() => dispatchSettings({ ...SETTINGS, config: { secrets } })).toThrow(/secrets\.1\.name/);
  });

  it("carries modelFallback gemini-3.1-flash-lite beside the model", () => {
    const settings = dispatchSettings({ ...SETTINGS, model: "claude-sonnet-5", modelFallback: "gemini-3.1-flash-lite" });

    expect(settings.modelFallback).toBe("gemini-3.1-flash-lite");
  });
});
