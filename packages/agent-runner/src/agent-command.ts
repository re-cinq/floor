// The argv that runs one agent station with the host's CLI, ported from agentcore's vendors/*/agent.d
import type { Vendor } from "./vendor.js";

export interface AgentCommandSettings {
  model?: string;
  effort?: "low" | "medium" | "high";
  maxTurns?: number;
  disallowedTools?: string[];
}

export interface AgentCommandInput {
  vendor: Vendor;
  settings: AgentCommandSettings;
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
  const { settings, permission, writableFolders } = input;
  const disallowedTools = settings.disallowedTools ?? [];
  const maxTurns = settings.maxTurns && settings.maxTurns > 0 ? String(settings.maxTurns) : undefined;

  return ["claude", "--print", "--verbose", "--output-format", "stream-json", "--setting-sources", "project", ...optionalFlag("--model", settings.model), ...optionalFlag("--effort", settings.effort), ...permissionFlags[permission], ...claudeGitAndGhFlags(input), ...folderFlags("--add-dir", writableFolders), ...disallowedTools.flatMap((tool) => ["--disallowedTools", tool]), ...optionalFlag("--max-turns", maxTurns)];
}

function claudeGitAndGhFlags(input: AgentCommandInput): string[] {
  return grantsGitAndGh(input) ? ["--allowedTools", "Bash(git:*)", "--allowedTools", "Bash(gh:*)"] : [];
}

function folderFlags(flag: string, folders: string[] = []): string[] {
  return folders.flatMap((folder) => [flag, folder]);
}

function optionalFlag(flag: string, value: string | undefined): string[] {
  return value ? [flag, value] : [];
}

/** Codex reads only, unless told otherwise, in a folder the person never trusted. */
const codexPermissionFlags: PermissionFlags = {
  acceptEdits: ["--sandbox", "workspace-write"],
  bypass: ["--dangerously-bypass-approvals-and-sandbox"],
};

// Codex governs tools through its sandbox, as agentcore's codex/agent.d does, so it has no max-turns or disallowed-tools flags; `--skip-git-repo-check` is always passed because codex refuses to run outside a git repository and a visit's folder is not one
function codexCommand(input: AgentCommandInput): string[] {
  const { settings, permission, writableFolders } = input;

  return ["codex", "exec", "--json", "--skip-git-repo-check", ...optionalFlag("--model", settings.model), ...codexEffortFlags(settings.effort), ...codexPermissionFlags[permission], ...codexGitAndGhFlags(input), ...folderFlags("--add-dir", writableFolders), "-"];
}

function codexEffortFlags(effort: AgentCommandSettings["effort"]): string[] {
  return effort ? ["-c", `model_reasoning_effort=${effort}`] : [];
}

function codexGitAndGhFlags(input: AgentCommandInput): string[] {
  return grantsGitAndGh(input) ? ["-c", "sandbox_workspace_write.network_access=true"] : [];
}

const geminiPermissionFlags: PermissionFlags = {
  acceptEdits: ["--approval-mode", "auto_edit"],
  bypass: ["--yolo"],
};

// The prompt comes on stdin and gemini appends it to the empty `--prompt`; `--skip-trust` because a visit folder is an untrusted workspace and headless gemini refuses one
function geminiCommand(input: AgentCommandInput): string[] {
  const { settings, permission, writableFolders } = input;

  return ["gemini", "--prompt", "", "--output-format", "stream-json", "--skip-trust", ...optionalFlag("--model", settings.model), ...geminiPermissionFlags[permission], ...geminiGitAndGhFlags(input), ...folderFlags("--include-directories", writableFolders)];
}

function geminiGitAndGhFlags(input: AgentCommandInput): string[] {
  return grantsGitAndGh(input) ? ["--allowed-tools", "run_shell_command(git)", "--allowed-tools", "run_shell_command(gh)"] : [];
}

function grantsGitAndGh({ permission, gitAndGh }: AgentCommandInput): boolean {
  return gitAndGh === true && permission === "acceptEdits";
}

const commandBuilders: Partial<Record<Vendor, (input: AgentCommandInput) => string[]>> = {
  claude: claudeCommand,
  codex: codexCommand,
  gemini: geminiCommand,
};

export const runnableVendors = Object.keys(commandBuilders);

export function agentCommand(input: AgentCommandInput): string[] {
  const build = commandBuilders[input.vendor];
  if (!build) throw new Error(`No agent command for vendor ${input.vendor}`);

  return build(input);
}
