import { describe, expect, it } from "vitest";
import { mockCommandOf } from "./mock-command.js";

describe("mockCommandOf", () => {
  it("prints one JSON line with one turn for claude", () => {
    expect(mockCommandOf("claude", "the prompt", "reply.txt")).toEqual([
      "claude", "--print", "--output-format", "json", "--setting-sources", "project", "--max-turns", "1", "--", "the prompt",
    ]);
  });

  it("writes the last message to reply.txt read-only for codex", () => {
    expect(mockCommandOf("codex", "the prompt", "reply.txt")).toEqual([
      "codex", "exec", "--skip-git-repo-check", "--sandbox", "read-only", "--output-last-message", "reply.txt", "--", "the prompt",
    ]);
  });
});
