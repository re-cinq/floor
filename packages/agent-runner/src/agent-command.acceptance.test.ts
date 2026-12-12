import { describe, expect, it } from "vitest";
import { agentCommand } from "./agent-command.js";

describe("agentCommand effort", () => {
  it("places --effort high right after --model claude-haiku-5-5 for claude", () => {
    const command = agentCommand({
      vendor: "claude",
      settings: { model: "claude-haiku-5-5", effort: "high" },
      permission: "acceptEdits",
    });

    expect(command.join(" ")).toContain("--model claude-haiku-5-5 --effort high");
  });

  it("places -c model_reasoning_effort=low right after --model gpt-6 for codex", () => {
    const command = agentCommand({
      vendor: "codex",
      settings: { model: "gpt-6", effort: "low" },
      permission: "acceptEdits",
    });

    expect(command.join(" ")).toContain("--model gpt-6 -c model_reasoning_effort=low");
  });

  it("omits effort flags when effort is not given", () => {
    const claude = agentCommand({ vendor: "claude", settings: { model: "claude-haiku-5-5" }, permission: "acceptEdits" });
    const codex = agentCommand({ vendor: "codex", settings: { model: "gpt-6" }, permission: "acceptEdits" });

    expect({
      claudeHasEffort: claude.includes("--effort"),
      codexHasEffort: codex.some((flag) => flag.startsWith("model_reasoning_effort=")),
    }).toEqual({ claudeHasEffort: false, codexHasEffort: false });
  });
});
