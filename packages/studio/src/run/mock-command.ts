import type { Harness } from "./harness.js";

export function mockCommandOf(harness: Harness, replyFile: string): string[] {
  return harness === "claude"
    ? ["claude", "--print", "--output-format", "json", "--setting-sources", "project", "--max-turns", "1"]
    : ["codex", "exec", "--skip-git-repo-check", "--sandbox", "read-only", "--output-last-message", replyFile, "-"];
}
