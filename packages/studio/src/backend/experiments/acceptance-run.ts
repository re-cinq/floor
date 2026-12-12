import { execFile } from "node:child_process";

const TAIL_LENGTH = 4000;
const FIFTEEN_MINUTES_MS = 900_000;

export interface AcceptanceRunInput {
  /** The subject's `acceptance_command`, where `{files}` stands for the acceptance files. */
  command: string;
  files: string[];
  folder: string;
  env: NodeJS.ProcessEnv;
  timeoutMs?: number;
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

/** Runs the command with `sh -c` in the folder; a command that fails or outlives its limit is not passed. */
export function acceptanceRunOf({ command, files, folder, env, timeoutMs = FIFTEEN_MINUTES_MS }: AcceptanceRunInput): Promise<AcceptanceRun> {
  return new Promise((resolve) => {
    execFile("sh", ["-c", commandWithFiles(command, files)], { cwd: folder, env, timeout: timeoutMs, maxBuffer: Infinity }, (error, stdout, stderr) => {
      resolve({ passed: error === null, timedOut: error?.killed === true, tail: `${stdout}${stderr}`.slice(-TAIL_LENGTH) });
    });
  });
}
