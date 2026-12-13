// Runs one scoring command with `sh -c`, stopping it and everything it started at its limit or when Studio closes.
import { runProcess } from "@floor/agent-runner";

const TAIL_LENGTH = 4000;
const FIFTEEN_MINUTES_MS = 900_000;
const FIVE_SECONDS_MS = 5000;

export interface ShellRunInput {
  command: string;
  folder: string;
  env: NodeJS.ProcessEnv;
  timeoutMs?: number;
  /** How long a command past its limit has to end by itself before it is killed. */
  graceMs?: number;
  /** Aborted when Studio closes: the command is stopped, and the run throws the signal's reason in place of a result. */
  stopping?: AbortSignal;
}

export interface ShellRun {
  passed: boolean;
  timedOut: boolean;
  /** Null when the command was stopped at its limit or could not start. */
  exitCode: number | null;
  /** The last 4000 characters of what the command wrote. */
  tail: string;
}

/** Runs the command in the folder; a command that fails or outlives its limit is not passed. */
export async function shellRunOf({ command, folder, env, stopping, ...limits }: ShellRunInput): Promise<ShellRun> {
  const output = { tail: "" };

  stopping?.throwIfAborted();
  const running = runProcess({ command: ["sh", "-c", command], folder, env: env as Record<string, string> }, ({ text }) => {
    output.tail = `${output.tail}${text}\n`.slice(-TAIL_LENGTH - 1);
  });
  const { exitCode, timedOut } = await stoppedWith(stopping, running, () => endedWithin(running, limits));

  return { passed: exitCode === 0 && !timedOut, timedOut, exitCode: timedOut ? null : exitCode, tail: output.tail.slice(0, -1) };
}

/** What `ended` gives, the process being stopped when `stopping` aborts; throws the abort's reason when it did. */
async function stoppedWith<T>(stopping: AbortSignal | undefined, running: ReturnType<typeof runProcess>, ended: () => Promise<T>): Promise<T> {
  const stop = () => running.cancel();

  stopping?.addEventListener("abort", stop);
  const ending = await ended();

  stopping?.removeEventListener("abort", stop);
  stopping?.throwIfAborted();

  return ending;
}

/** How the process ended, stopped at its limit, and killed when it has not ended a grace after that. */
async function endedWithin(running: ReturnType<typeof runProcess>, { timeoutMs = FIFTEEN_MINUTES_MS, graceMs = FIVE_SECONDS_MS }: Pick<ShellRunInput, "timeoutMs" | "graceMs">) {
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
