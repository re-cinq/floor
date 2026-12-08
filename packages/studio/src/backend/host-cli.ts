// Finding the command line tools installed on this machine.
import { accessSync, constants } from "node:fs";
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
