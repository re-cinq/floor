import type { Harness } from "./harness.js";

export function mockCommandOf(harness: Harness, prompt: string, replyFile: string): string[] {
  return harness === "claude"
    ? ["claude", "--print", "--output-format", "json", "--setting-sources", "project", "--max-turns", "1", "--", prompt]
    : ["codex", "exec", "--skip-git-repo-check", "--sandbox", "read-only", "--output-last-message", replyFile, "--", prompt];
}
