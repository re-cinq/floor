import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const entryPath = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const TEST_TIMEOUT_MS = 10_000;
const KILL_AFTER_MS = 5_000;

const folders: string[] = [];

afterEach(() => {
  folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true }));
});

function runEntry(env: Record<string, string>): Promise<{ exitCode: number | null; stderr: string }> {
  const home = mkdtempSync(join(tmpdir(), "cluster-agent-home-"));
  folders.push(home);
  const child = spawn(process.execPath, [entryPath], {
    env: { PATH: process.env.PATH ?? "", HOME: home, KUBECONFIG: join(home, "missing"), ...env },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
  const killTimer = setTimeout(() => child.kill("SIGKILL"), KILL_AFTER_MS);

  return new Promise((resolve) =>
    child.on("close", (exitCode) => {
      clearTimeout(killTimer);
      resolve({ exitCode, stderr });
    }),
  );
}

describe("cluster-agent entry", () => {
  it(
    'exits 1 naming FLOOR_CLAIM_IDLE_MS when it is "0", before touching the cluster',
    async () => {
      const result = await runEntry({
        FLOOR_API_URL: "http://127.0.0.1:9",
        FLOOR_CLUSTER_AGENT_TOKEN: "secret",
        FLOOR_CLUSTER_ID: "test",
        FLOOR_HEALTH_PORT: "0",
        FLOOR_CLAIM_IDLE_MS: "0",
      });

      expect(result).toMatchObject({
        exitCode: 1,
        stderr: expect.stringMatching(
          /\[cluster-agent\] fatal:.*FLOOR_CLAIM_IDLE_MS is a whole number of milliseconds from 1 to 2147483647, not "0"/s,
        ),
      });
    },
    TEST_TIMEOUT_MS,
  );
});
