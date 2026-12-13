import { shellRunOf, type ShellRunInput } from "./shell-run.js";

export interface AcceptanceRunInput extends Omit<ShellRunInput, "command"> {
  /** The subject's `acceptance_command`, where `{files}` stands for the acceptance files. */
  command: string;
  files: string[];
}

export interface AcceptanceRun {
  passed: boolean;
  timedOut: boolean;
  /** The last 4000 characters of what the command wrote. */
  tail: string;
}

/** The command with each file quoted for the shell in place of `{files}`. */
export function commandWithFiles(command: string, files: string[]): string {
  return command.replaceAll("{files}", () => files.map(quoted).join(" "));
}

function quoted(file: string): string {
  return `'${file.replaceAll("'", `'\\''`)}'`;
}

/** Runs the acceptance command on the files; a command that fails or outlives its limit is not passed. */
export async function acceptanceRunOf({ command, files, ...run }: AcceptanceRunInput): Promise<AcceptanceRun> {
  const { passed, timedOut, tail } = await shellRunOf({ ...run, command: commandWithFiles(command, files) });

  return { passed, timedOut, tail };
}
