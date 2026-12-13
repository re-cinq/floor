import { runProcess } from "@floor/agent-runner";

const TAIL_LENGTH = 4000;
const FIFTEEN_MINUTES_MS = 900_000;
const FIVE_SECONDS_MS = 5000;

export interface AcceptanceRunInput {
  /** The subject's `acceptance_command`, where `{files}` stands for the acceptance files. */
  command: string;
  files: string[];
  folder: string;
  env: NodeJS.ProcessEnv;
  timeoutMs?: number;
  /** How long a command past its limit has to end by itself before it is killed. */
  graceMs?: number;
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

/** Runs the command with `sh -c` in the folder; a command that fails or outlives its limit is not passed. At the limit everything it started is stopped with it. */
export async function acceptanceRunOf({ command, files, folder, env, timeoutMs = FIFTEEN_MINUTES_MS, graceMs = FIVE_SECONDS_MS }: AcceptanceRunInput): Promise<AcceptanceRun> {
  const output = { tail: "", timedOut: false };
  const running = runProcess({ command: ["sh", "-c", commandWithFiles(command, files)], folder, env: env as Record<string, string> }, ({ text }) => {
    output.tail = `${output.tail}${text}\n`.slice(-TAIL_LENGTH - 1);
  });
  const limit = setTimeout(() => {
    output.timedOut = true;
    running.cancel();
  }, timeoutMs);
  const kill = setTimeout(() => running.cancel("SIGKILL"), timeoutMs + graceMs);
  const { exitCode } = await running.done;

  clearTimeout(limit);
  clearTimeout(kill);

  return { passed: exitCode === 0 && !output.timedOut, timedOut: output.timedOut, tail: output.tail.slice(0, -1) };
}
