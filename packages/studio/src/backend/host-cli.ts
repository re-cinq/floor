// Finding the command line tools installed on this machine.
import { accessSync, constants } from "node:fs";
import { delimiter, join } from "node:path";
import type { StudioContext } from "./requests.js";

/** The PATH the agents of a run get, else this process's own. */
export function hostPathOf(context: StudioContext): string {
  return context.runEnv?.PATH ?? process.env.PATH ?? "";
}

export function isExecutable(file: string): boolean {
  try {
    accessSync(file, constants.X_OK);

    return true;
  } catch {
    return false;
  }
}

/** Whether each agent CLI Studio can start is found on the host PATH. */
export function cliStatesOf(context: StudioContext): { name: "claude" | "codex" | "gemini"; found: boolean }[] {
  const directories = hostPathOf(context).split(delimiter).filter((directory) => directory !== "");

  return (["claude", "codex", "gemini"] as const).map((name) => ({ name, found: directories.some((directory) => isExecutable(join(directory, name))) }));
}
