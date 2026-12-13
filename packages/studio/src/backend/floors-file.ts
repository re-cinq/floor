import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** One floor Studio knows: its token is read from the environment variable `token_env` names. */
export interface FloorEntry {
  name: string;
  url: string;
  // eslint-disable-next-line @typescript-eslint/naming-convention -- floors.json spells this key in snake_case
  token_env: string;
}

/** The floors of `$XDG_CONFIG_HOME/floor-studio/floors.json`; a missing, unreadable or malformed file lists none. */
export function floorsOf(): FloorEntry[] {
  try {
    const parsed: unknown = JSON.parse(readFileSync(floorsFile(), "utf8"));

    return Array.isArray(parsed) ? parsed.filter(isFloorEntry) : [];
  } catch {
    return [];
  }
}

function isFloorEntry(value: unknown): value is FloorEntry {
  const entry = value as Partial<Record<keyof FloorEntry, unknown>> | null;

  return typeof entry?.name === "string" && typeof entry.url === "string" && typeof entry.token_env === "string";
}

function floorsFile(): string {
  return join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "floor-studio", "floors.json");
}
