import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const entryPath = fileURLToPath(new URL("../dist/local-agents-main.js", import.meta.url));
const TEST_TIMEOUT_MS = 10_000;
const POLL_MS = 20;

const requiredEnv = {
  FLOOR_API_URL: "http://127.0.0.1:1",
  FLOOR_CLUSTER_AGENT_TOKEN: "secret",
};

interface RunningEntry {
  child: ChildProcess;
  output: { stdout: string; stderr: string };
  exited: Promise<number | null>;
}

const children: ChildProcess[] = [];
const folders: string[] = [];

afterEach(() => {
  children.splice(0).forEach((child) => child.kill("SIGKILL"));
  folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true }));
});

function startEntry(env: Record<string, string>): RunningEntry {
  const child = spawn(process.execPath, [entryPath], {
    env: { PATH: process.env.PATH ?? "", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  const output = { stdout: "", stderr: "" };
  child.stdout.on("data", (chunk: Buffer) => (output.stdout += chunk.toString()));
  child.stderr.on("data", (chunk: Buffer) => (output.stderr += chunk.toString()));
  const exited = new Promise<number | null>((resolve) => child.on("close", (code) => resolve(code)));

  return { child, output, exited };
}

async function waitForStderr(entry: RunningEntry, text: string): Promise<void> {
  const { output } = entry;

  while (!output.stderr.includes(text)) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

describe("local-agents-main", () => {
  it(
    "exits 1 with a fatal line when FLOOR_API_URL is missing",
    async () => {
      const entry = startEntry({ FLOOR_CLUSTER_AGENT_TOKEN: "secret" });

      const exitCode = await entry.exited;

      expect({ exitCode, stderr: entry.output.stderr }).toMatchObject({
        exitCode: 1,
        stderr: expect.stringMatching(/\[local-agents\] fatal:.*missing required environment variable FLOOR_API_URL/s),
      });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'exits 1 naming the permission when FLOOR_LOCAL_AGENTS_PERMISSION is "yolo"',
    async () => {
      const entry = startEntry({ ...requiredEnv, FLOOR_LOCAL_AGENTS_PERMISSION: "yolo" });

      const exitCode = await entry.exited;

      expect({ exitCode, stderr: entry.output.stderr }).toMatchObject({
        exitCode: 1,
        stderr: expect.stringContaining('FLOOR_LOCAL_AGENTS_PERMISSION must be acceptEdits or bypass, got "yolo"'),
      });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'exits 1 naming FLOOR_CLAIM_IDLE_MS when it is "0"',
    async () => {
      const entry = startEntry({ ...requiredEnv, FLOOR_CLAIM_IDLE_MS: "0" });

      const exitCode = await entry.exited;

      expect({ exitCode, stderr: entry.output.stderr }).toMatchObject({
        exitCode: 1,
        stderr: expect.stringMatching(
          /\[local-agents\] fatal:.*FLOOR_CLAIM_IDLE_MS is a whole number of milliseconds from 1 to 2147483647, not "0"/s,
        ),
      });
    },
    TEST_TIMEOUT_MS,
  );

  it.each(["SIGTERM", "SIGINT"] as const)(
    "exits 0 logging stopped when %s arrives while the floor is unreachable",
    async (signal) => {
      const root = mkdtempSync(join(tmpdir(), "local-agents-main-"));
      folders.push(root);
      const entry = startEntry({ ...requiredEnv, FLOOR_CLAIM_IDLE_MS: "50", FLOOR_LOCAL_AGENTS_ROOT: root });

      await waitForStderr(entry, "[local-agents] the floor could not be reached; trying again");
      entry.child.kill(signal);
      const exitCode = await entry.exited;

      expect({ exitCode, stdout: entry.output.stdout }).toMatchObject({
        exitCode: 0,
        stdout: expect.stringContaining("[local-agents] stopped"),
      });
    },
    TEST_TIMEOUT_MS,
  );
});
