import { describe, expect, it } from "vitest";
import { secretsSubsystemProblem } from "./secrets-subsystem.js";

describe("secretsSubsystemProblem", () => {
  it("finds no problem with ai-agent-subsystem 0.23.0, the first that reads a secret from the Secret its entry names", () => {
    expect(secretsSubsystemProblem({ version: "0.23.0", clis: {} })).toBe("");
  });

  it("finds no problem with v0.24.1 and with 1.0.0", () => {
    expect([secretsSubsystemProblem({ version: "v0.24.1", clis: {} }), secretsSubsystemProblem({ version: "1.0.0", clis: {} })]).toEqual(["", ""]);
  });

  it("says 0.22.0 would read the secret from agent-secrets", () => {
    expect(secretsSubsystemProblem({ version: "0.22.0", clis: {} })).toBe("this cluster runs ai-agent-subsystem 0.22.0, which reads every secret from agent-secrets; a secret of a repository needs v0.23.0 or later");
  });

  it("says so of a cluster whose subsystem names no version", () => {
    expect(secretsSubsystemProblem(null)).toBe("this cluster's ai-agent-subsystem names no version, and one older than v0.23.0 reads every secret from agent-secrets");
  });

  it("says so of a version it cannot read, latest", () => {
    expect(secretsSubsystemProblem({ version: "latest", clis: {} })).toBe("this cluster runs ai-agent-subsystem latest, which reads every secret from agent-secrets; a secret of a repository needs v0.23.0 or later");
  });
});
