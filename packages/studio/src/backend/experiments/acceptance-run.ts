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
  /** Aborted when Studio closes: the command is stopped, and the run throws the signal's reason in place of a result. */
  stopping?: AbortSignal;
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
export async function acceptanceRunOf({ command, files, folder, env, stopping, ...limits }: AcceptanceRunInput): Promise<AcceptanceRun> {
  const output = { tail: "" };

  stopping?.throwIfAborted();
  const running = runProcess({ command: ["sh", "-c", commandWithFiles(command, files)], folder, env: env as Record<string, string> }, ({ text }) => {
    output.tail = `${output.tail}${text}\n`.slice(-TAIL_LENGTH - 1);
  });
  const stop = () => running.cancel();

  stopping?.addEventListener("abort", stop);
  const { exitCode, timedOut } = await endedWithin(running, limits);

  stopping?.removeEventListener("abort", stop);
  stopping?.throwIfAborted();

  return { passed: exitCode === 0 && !timedOut, timedOut, tail: output.tail.slice(0, -1) };
}

/** How the process ended, stopped at its limit, and killed when it has not ended a grace after that. */
async function endedWithin(running: ReturnType<typeof runProcess>, { timeoutMs = FIFTEEN_MINUTES_MS, graceMs = FIVE_SECONDS_MS }: Pick<AcceptanceRunInput, "timeoutMs" | "graceMs">) {
  const limit = { passed: false };
  const timers = [
    setTimeout(() => {
      limit.passed = true;
      running.cancel();
    }, timeoutMs),
    setTimeout(() => running.cancel("SIGKILL"), timeoutMs + graceMs),
  ];
  const { exitCode } = await running.done;

  timers.forEach(clearTimeout);

  return { exitCode, timedOut: limit.passed };
}
