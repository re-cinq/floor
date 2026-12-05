// Pure: the settings of the local agents entry, read from the environment and checked before anything starts.
import { resolve } from "node:path";
import { enforce } from "@re-cinq/floor-assembly-lines";

export interface LocalAgentsSettings {
  floorUrl: string;
  token: string;
  clusterId: string;
  root: string;
  permission: "acceptEdits" | "bypass";
  gitAndGh: boolean;
  checkouts: Record<string, string>;
}

export function localAgentsSettingsFrom(
  env: Record<string, string | undefined>,
  cwd: string,
): LocalAgentsSettings {
  return {
    floorUrl: required(env, "FLOOR_API_URL"),
    token: required(env, "FLOOR_CLUSTER_AGENT_TOKEN"),
    clusterId: given(env, "FLOOR_CLUSTER_ID") ?? "local",
    root: resolve(cwd, given(env, "FLOOR_LOCAL_AGENTS_ROOT") ?? ".floor-agents"),
    permission: permissionFrom(given(env, "FLOOR_LOCAL_AGENTS_PERMISSION") ?? "acceptEdits"),
    gitAndGh: gitAndGhFrom(given(env, "FLOOR_LOCAL_AGENTS_GIT_AND_GH") ?? "0"),
    checkouts: checkoutsFrom(env.FLOOR_LOCAL_CHECKOUTS ?? "", cwd),
  };
}

function checkoutsFrom(raw: string, cwd: string): Record<string, string> {
  const entries = raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");

  return Object.fromEntries(
    entries.map((entry) => {
      const separator = entry.indexOf("=");
      const repoUrl = entry.slice(0, separator);
      const folder = entry.slice(separator + 1);
      enforce(
        separator > 0 && folder !== "",
        `FLOOR_LOCAL_CHECKOUTS entry "${entry}" must be <repoUrl>=<folder>`,
      );

      return [repoUrl, resolve(cwd, folder)];
    }),
  );
}

function permissionFrom(raw: string): LocalAgentsSettings["permission"] {
  enforce(
    raw === "acceptEdits" || raw === "bypass",
    `FLOOR_LOCAL_AGENTS_PERMISSION must be acceptEdits or bypass, got "${raw}"`,
  );

  return raw;
}

function gitAndGhFrom(raw: string): boolean {
  enforce(raw === "1" || raw === "0", `FLOOR_LOCAL_AGENTS_GIT_AND_GH must be 1 or 0, got "${raw}"`);

  return raw === "1";
}

function given(env: Record<string, string | undefined>, name: string): string | undefined {
  return env[name] === "" ? undefined : env[name];
}

function required(env: Record<string, string | undefined>, name: string): string {
  const value = given(env, name);
  enforce(value !== undefined, `missing required environment variable ${name}`);

  return value;
}
