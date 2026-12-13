// Spawns an agent CLI in a folder, feeding it the input on stdin and streaming its stdout and stderr line by line, with cancel; ends with its exit code or why it could not start.
import { spawn } from "node:child_process";
import type { Readable } from "node:stream";
import { createInterface } from "node:readline";

export interface RunProcessRequest {
  command: string[];
  folder: string;
  env?: Record<string, string>;
  input?: string;
}

export interface RunLine {
  stream: "stdout" | "stderr";
  text: string;
}

export interface ProcessEnding {
  exitCode: number | null;
  error?: string;
}

export interface RunningProcess {
  done: Promise<ProcessEnding>;
  /** Ends the process and everything it started, with SIGTERM unless another signal is named. */
  cancel(signal?: NodeJS.Signals): void;
}

export function runProcess(
  request: RunProcessRequest,
  onLine: (line: RunLine) => void,
): RunningProcess {
  const [program, ...args] = request.command;
  const child = spawn(program, args, {
    cwd: request.folder,
    env: { ...process.env, ...request.env },
    stdio: ["pipe", "pipe", "pipe"],
    detached: true,
  });
  // A stdin write error means the child stopped reading its input; its exit code already tells how it ended.
  child.stdin.on("error", () => {});
  child.stdin.end(request.input);
  readLines(child.stdout, "stdout", onLine);
  readLines(child.stderr, "stderr", onLine);
  const done = new Promise<ProcessEnding>((resolve) => {
    child.on("error", (cause) =>
      resolve({ exitCode: null, error: `could not start ${program}: ${cause.message}` }),
    );
    child.on("close", (exitCode) => resolve({ exitCode }));
  });

  const cancel = (signal: NodeJS.Signals = "SIGTERM") => {
    if (child.pid !== undefined) signalGroup(child.pid, signal);
  };

  return { done, cancel };
}

function signalGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch (error) {
    const hasExited = error instanceof Error && "code" in error && error.code === "ESRCH";
    if (!hasExited) throw error;
  }
}

function readLines(
  input: Readable,
  stream: RunLine["stream"],
  onLine: (line: RunLine) => void,
): void {
  createInterface({ input }).on("line", (text) => onLine({ stream, text }));
}
