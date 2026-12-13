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
  return readFloors().floors;
}

/** The floors with why the file could not be read as a list: a missing file is no floors and no problem. */
export function readFloors(): { floors: FloorEntry[]; problem?: string } {
  let text: string;

  try {
    text = readFileSync(floorsFile(), "utf8");
  } catch {
    return { floors: [] };
  }

  try {
    const parsed: unknown = JSON.parse(text);

    if (Array.isArray(parsed) && parsed.every(isFloorEntry)) return { floors: parsed };
  } catch {
    // falls through to the problem below
  }

  return { floors: [], problem: "floors.json is not a list of { name, url, token_env }" };
}

function isFloorEntry(value: unknown): value is FloorEntry {
  const entry = value as Partial<Record<keyof FloorEntry, unknown>> | null;

  return typeof entry?.name === "string" && typeof entry.url === "string" && typeof entry.token_env === "string";
}

function floorsFile(): string {
  return join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "floor-studio", "floors.json");
}
