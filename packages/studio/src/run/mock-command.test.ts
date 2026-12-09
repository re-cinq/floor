import { describe, expect, it } from "vitest";
import { mockCommandOf } from "./mock-command.js";

describe("mockCommandOf", () => {
  it("prints one JSON line with one turn for claude", () => {
    expect(mockCommandOf("claude", "reply.txt")).toEqual([
      "claude", "--print", "--output-format", "json", "--setting-sources", "project", "--max-turns", "1",
    ]);
  });

  it("writes the last message to reply.txt read-only and reads the prompt from stdin for codex", () => {
    expect(mockCommandOf("codex", "reply.txt")).toEqual([
      "codex", "exec", "--skip-git-repo-check", "--sandbox", "read-only", "--output-last-message", "reply.txt", "-",
    ]);
  });
});
