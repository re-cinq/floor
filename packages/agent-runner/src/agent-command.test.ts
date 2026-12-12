import { describe, expect, it } from "vitest";
import { agentCommand } from "./agent-command.js";

type CommandInput = Parameters<typeof agentCommand>[0];

describe("agentCommand", () => {
  it.each<{ name: string; input: CommandInput; argv: string[] }>([
    {
      name: "claude with model and acceptEdits",
      input: { vendor: "claude", settings: { model: "claude-sonnet-5-5" }, permission: "acceptEdits" },
      argv: ["claude", "--print", "--verbose", "--output-format", "stream-json", "--setting-sources", "project", "--model", "claude-sonnet-5-5", "--permission-mode", "acceptEdits"],
    },
    {
      name: "claude with max turns 30",
      input: { vendor: "claude", settings: { model: "claude-sonnet-5-5", maxTurns: 30 }, permission: "acceptEdits" },
      argv: ["claude", "--print", "--verbose", "--output-format", "stream-json", "--setting-sources", "project", "--model", "claude-sonnet-5-5", "--permission-mode", "acceptEdits", "--max-turns", "30"],
    },
    {
      name: "claude without a model",
      input: { vendor: "claude", settings: {}, permission: "acceptEdits" },
      argv: ["claude", "--print", "--verbose", "--output-format", "stream-json", "--setting-sources", "project", "--permission-mode", "acceptEdits"],
    },
    {
      name: "claude with disallowed tools Bash and WebFetch",
      input: { vendor: "claude", settings: { model: "claude-sonnet-5-5", disallowedTools: ["Bash", "WebFetch"] }, permission: "acceptEdits" },
      argv: ["claude", "--print", "--verbose", "--output-format", "stream-json", "--setting-sources", "project", "--model", "claude-sonnet-5-5", "--permission-mode", "acceptEdits", "--disallowedTools", "Bash", "--disallowedTools", "WebFetch"],
    },
    {
      name: "claude bypassing permissions keeps disallowed tool Bash",
      input: { vendor: "claude", settings: { model: "claude-sonnet-5-5", disallowedTools: ["Bash"] }, permission: "bypass" },
      argv: ["claude", "--print", "--verbose", "--output-format", "stream-json", "--setting-sources", "project", "--model", "claude-sonnet-5-5", "--dangerously-skip-permissions", "--disallowedTools", "Bash"],
    },
    {
      name: "codex with model gpt-5 and acceptEdits",
      input: { vendor: "codex", settings: { model: "gpt-5" }, permission: "acceptEdits" },
      argv: ["codex", "exec", "--json", "--skip-git-repo-check", "--model", "gpt-5", "--sandbox", "workspace-write", "-"],
    },
    {
      name: "codex with model gpt-5 bypassing approvals",
      input: { vendor: "codex", settings: { model: "gpt-5" }, permission: "bypass" },
      argv: ["codex", "exec", "--json", "--skip-git-repo-check", "--model", "gpt-5", "--dangerously-bypass-approvals-and-sandbox", "-"],
    },
    {
      name: "claude bypassing permissions with gitAndGh",
      input: { vendor: "claude", settings: {}, permission: "bypass", gitAndGh: true },
      argv: ["claude", "--print", "--verbose", "--output-format", "stream-json", "--setting-sources", "project", "--dangerously-skip-permissions"],
    },
    {
      name: "codex bypassing approvals with gitAndGh",
      input: { vendor: "codex", settings: {}, permission: "bypass", gitAndGh: true },
      argv: ["codex", "exec", "--json", "--skip-git-repo-check", "--dangerously-bypass-approvals-and-sandbox", "-"],
    },
    {
      name: "claude with no writable folders",
      input: { vendor: "claude", settings: {}, permission: "acceptEdits", writableFolders: [] },
      argv: ["claude", "--print", "--verbose", "--output-format", "stream-json", "--setting-sources", "project", "--permission-mode", "acceptEdits"],
    },
    {
      name: "codex with no writable folders",
      input: { vendor: "codex", settings: {}, permission: "acceptEdits", writableFolders: [] },
      argv: ["codex", "exec", "--json", "--skip-git-repo-check", "--sandbox", "workspace-write", "-"],
    },
    {
      name: "claude acceptEdits with gitAndGh",
      input: { vendor: "claude", settings: {}, permission: "acceptEdits", gitAndGh: true },
      argv: ["claude", "--print", "--verbose", "--output-format", "stream-json", "--setting-sources", "project", "--permission-mode", "acceptEdits", "--allowedTools", "Bash(git:*)", "--allowedTools", "Bash(gh:*)"],
    },
    {
      name: "codex acceptEdits with gitAndGh",
      input: { vendor: "codex", settings: {}, permission: "acceptEdits", gitAndGh: true },
      argv: ["codex", "exec", "--json", "--skip-git-repo-check", "--sandbox", "workspace-write", "-c", "sandbox_workspace_write.network_access=true", "-"],
    },
    {
      name: "claude with writable folders /srv/app and /srv/lib",
      input: { vendor: "claude", settings: {}, permission: "acceptEdits", writableFolders: ["/srv/app", "/srv/lib"] },
      argv: ["claude", "--print", "--verbose", "--output-format", "stream-json", "--setting-sources", "project", "--permission-mode", "acceptEdits", "--add-dir", "/srv/app", "--add-dir", "/srv/lib"],
    },
    {
      name: "codex with writable folders /srv/app and /srv/lib",
      input: { vendor: "codex", settings: {}, permission: "acceptEdits", writableFolders: ["/srv/app", "/srv/lib"] },
      argv: ["codex", "exec", "--json", "--skip-git-repo-check", "--sandbox", "workspace-write", "--add-dir", "/srv/app", "--add-dir", "/srv/lib", "-"],
    },
    {
      name: "claude acceptEdits with gitAndGh and writable folder /srv/app",
      input: { vendor: "claude", settings: {}, permission: "acceptEdits", gitAndGh: true, writableFolders: ["/srv/app"] },
      argv: ["claude", "--print", "--verbose", "--output-format", "stream-json", "--setting-sources", "project", "--permission-mode", "acceptEdits", "--allowedTools", "Bash(git:*)", "--allowedTools", "Bash(gh:*)", "--add-dir", "/srv/app"],
    },
    {
      name: "codex acceptEdits with gitAndGh and writable folder /srv/app",
      input: { vendor: "codex", settings: {}, permission: "acceptEdits", gitAndGh: true, writableFolders: ["/srv/app"] },
      argv: ["codex", "exec", "--json", "--skip-git-repo-check", "--sandbox", "workspace-write", "-c", "sandbox_workspace_write.network_access=true", "--add-dir", "/srv/app", "-"],
    },
    {
      name: "gemini with model gemini-4-hydrogen and acceptEdits",
      input: { vendor: "gemini", settings: { model: "gemini-4-hydrogen" }, permission: "acceptEdits" },
      argv: ["gemini", "--prompt", "", "--output-format", "stream-json", "--skip-trust", "--model", "gemini-4-hydrogen", "--approval-mode", "auto_edit"],
    },
    {
      name: "gemini with model gemini-4-argon bypassing approvals",
      input: { vendor: "gemini", settings: { model: "gemini-4-argon" }, permission: "bypass" },
      argv: ["gemini", "--prompt", "", "--output-format", "stream-json", "--skip-trust", "--model", "gemini-4-argon", "--yolo"],
    },
    {
      name: "gemini without a model",
      input: { vendor: "gemini", settings: {}, permission: "acceptEdits" },
      argv: ["gemini", "--prompt", "", "--output-format", "stream-json", "--skip-trust", "--approval-mode", "auto_edit"],
    },
    {
      name: "gemini with writable folders /work/a and /work/b",
      input: { vendor: "gemini", settings: {}, permission: "acceptEdits", writableFolders: ["/work/a", "/work/b"] },
      argv: ["gemini", "--prompt", "", "--output-format", "stream-json", "--skip-trust", "--approval-mode", "auto_edit", "--include-directories", "/work/a", "--include-directories", "/work/b"],
    },
    {
      name: "gemini acceptEdits with gitAndGh",
      input: { vendor: "gemini", settings: {}, permission: "acceptEdits", gitAndGh: true },
      argv: ["gemini", "--prompt", "", "--output-format", "stream-json", "--skip-trust", "--approval-mode", "auto_edit", "--allowed-tools", "run_shell_command(git)", "--allowed-tools", "run_shell_command(gh)"],
    },
    {
      name: "gemini bypassing approvals with gitAndGh",
      input: { vendor: "gemini", settings: {}, permission: "bypass", gitAndGh: true },
      argv: ["gemini", "--prompt", "", "--output-format", "stream-json", "--skip-trust", "--yolo"],
    },
    {
      name: "gemini ignoring max turns 5 and disallowed tool WebFetch",
      input: { vendor: "gemini", settings: { maxTurns: 5, disallowedTools: ["WebFetch"] }, permission: "acceptEdits" },
      argv: ["gemini", "--prompt", "", "--output-format", "stream-json", "--skip-trust", "--approval-mode", "auto_edit"],
    },
    {
      name: "claude acceptEdits with gitAndGh, writable folder /srv/app, disallowed tool WebFetch and max turns 30",
      input: { vendor: "claude", settings: { disallowedTools: ["WebFetch"], maxTurns: 30 }, permission: "acceptEdits", gitAndGh: true, writableFolders: ["/srv/app"] },
      argv: ["claude", "--print", "--verbose", "--output-format", "stream-json", "--setting-sources", "project", "--permission-mode", "acceptEdits", "--allowedTools", "Bash(git:*)", "--allowedTools", "Bash(gh:*)", "--add-dir", "/srv/app", "--disallowedTools", "WebFetch", "--max-turns", "30"],
    },
  ])("returns argv for $name", ({ input, argv }) => {
    expect(agentCommand(input)).toEqual(argv);
  });

  it("throws No agent command for vendor opencode when opencode has no builder", () => {
    expect(() => agentCommand({ vendor: "opencode", settings: {}, permission: "acceptEdits" })).toThrow(
      new Error("No agent command for vendor opencode"),
    );
  });
});

describe("agentCommand effort without a model", () => {
  it("still passes the effort flag for claude and codex", () => {
    const claude = agentCommand({ vendor: "claude", settings: { effort: "medium" }, permission: "acceptEdits" });
    const codex = agentCommand({ vendor: "codex", settings: { effort: "medium" }, permission: "acceptEdits" });

    expect({ claude: claude.join(" ").includes("--effort medium"), codex: codex.join(" ").includes("-c model_reasoning_effort=medium") }).toEqual({ claude: true, codex: true });
  });
});
