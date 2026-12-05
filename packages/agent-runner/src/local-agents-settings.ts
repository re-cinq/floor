// Pure: the settings of the local agents entry, read from the environment and checked before anything starts.
import { resolve } from "node:path";
import { enforce } from "@re-cinq/floor-assembly-lines";

export interface LocalAgentsSettings {
  floorUrl: string;
  token: string;
  clusterId: string;
  root: string;
  permission: "acceptEdits" | "bypass";
  checkouts: Record<string, string>;
}

export function localAgentsSettingsFrom(
  env: Record<string, string | undefined>,
  cwd: string,
): LocalAgentsSettings {
  return {
    floorUrl: required(env, "FLOOR_API_URL"),
    token: required(env, "FLOOR_CLUSTER_AGENT_TOKEN"),
    clusterId: env.FLOOR_CLUSTER_ID ?? "local",
    root: resolve(cwd, env.FLOOR_LOCAL_AGENTS_ROOT ?? ".floor-agents"),
    permission: permissionFrom(env.FLOOR_LOCAL_AGENTS_PERMISSION ?? "acceptEdits"),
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

function required(env: Record<string, string | undefined>, name: string): string {
  const value = env[name];
  enforce(value !== undefined && value !== "", `missing required environment variable ${name}`);

  return value;
}
