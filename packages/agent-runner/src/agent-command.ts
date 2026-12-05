// The argv that runs one agent station with the host's CLI, ported from agentcore's vendors/*/agent.d
import type { Vendor } from "./vendor.js";

export interface AgentCommandSettings {
  model?: string;
  maxTurns?: number;
  disallowedTools?: string[];
}

export interface AgentCommandInput {
  vendor: Vendor;
  settings: AgentCommandSettings;
  prompt: string;
  permission: "acceptEdits" | "bypass";
  writableFolders?: string[];
  /** Under bypass this adds nothing: bypass already allows everything, and codex refuses a sandbox flag beside its bypass flag. */
  gitAndGh?: boolean;
}

type PermissionFlags = Record<AgentCommandInput["permission"], string[]>;

const permissionFlags: PermissionFlags = {
  acceptEdits: ["--permission-mode", "acceptEdits"],
  bypass: ["--dangerously-skip-permissions"],
};

/** `--setting-sources project`: the person's own settings and hooks stay out of the run, as in the pod, while their login still works (`--bare` would drop it). */
function claudeCommand(input: AgentCommandInput): string[] {
  const { settings, prompt, permission, writableFolders } = input;
  const disallowedTools = settings.disallowedTools ?? [];
  const maxTurns = settings.maxTurns && settings.maxTurns > 0 ? String(settings.maxTurns) : undefined;

  return ["claude", "--print", "--verbose", "--output-format", "stream-json", "--setting-sources", "project", ...optionalFlag("--model", settings.model), ...permissionFlags[permission], ...claudeGitAndGhFlags(input), ...addDirFlags(writableFolders), ...disallowedTools.flatMap((tool) => ["--disallowedTools", tool]), ...optionalFlag("--max-turns", maxTurns), "--", prompt];
}

function claudeGitAndGhFlags(input: AgentCommandInput): string[] {
  return grantsGitAndGh(input) ? ["--allowedTools", "Bash(git:*)", "--allowedTools", "Bash(gh:*)"] : [];
}

function addDirFlags(folders: string[] = []): string[] {
  return folders.flatMap((folder) => ["--add-dir", folder]);
}

function optionalFlag(flag: string, value: string | undefined): string[] {
  return value ? [flag, value] : [];
}

const codexPermissionFlags: PermissionFlags = {
  acceptEdits: [],
  bypass: ["--dangerously-bypass-approvals-and-sandbox"],
};

// Codex governs tools through its sandbox, as agentcore's codex/agent.d does, so it has no max-turns or disallowed-tools flags; `--skip-git-repo-check` is always passed because codex refuses to run outside a git repository and a visit's folder is not one
function codexCommand(input: AgentCommandInput): string[] {
  const { settings, prompt, permission, writableFolders } = input;

  return ["codex", "exec", "--json", "--skip-git-repo-check", ...optionalFlag("--model", settings.model), ...codexPermissionFlags[permission], ...codexGitAndGhFlags(input), ...addDirFlags(writableFolders), "--", prompt];
}

function codexGitAndGhFlags(input: AgentCommandInput): string[] {
  return grantsGitAndGh(input) ? ["--sandbox", "workspace-write", "-c", "sandbox_workspace_write.network_access=true"] : [];
}

function grantsGitAndGh({ permission, gitAndGh }: AgentCommandInput): boolean {
  return gitAndGh === true && permission === "acceptEdits";
}

const commandBuilders: Partial<Record<Vendor, (input: AgentCommandInput) => string[]>> = {
  claude: claudeCommand,
  codex: codexCommand,
};

export const runnableVendors = Object.keys(commandBuilders);

export function agentCommand(input: AgentCommandInput): string[] {
  const build = commandBuilders[input.vendor];
  if (!build) throw new Error(`No agent command for vendor ${input.vendor}`);

  return build(input);
}
