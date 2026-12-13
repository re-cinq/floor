import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const entryPath = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const HTTP_NO_CONTENT = 204;
const HTTP_NOT_FOUND = 404;
const TEST_TIMEOUT_MS = 10_000;
const CLAIM_WAIT_MS = 5_000;
const KILL_GRACE_MS = 1_000;
const LOOPBACK_HOST = "127.0.0.1";
const CLUSTER_ID = "east";
const KUBECONFIG_YAML = [
  "apiVersion: v1",
  "kind: Config",
  "clusters:",
  "- name: local",
  "  cluster:",
  "    server: https://127.0.0.1:9",
  "    insecure-skip-tls-verify: true",
  "contexts:",
  "- name: local",
  "  context:",
  "    cluster: local",
  "    user: local",
  "current-context: local",
  "users:",
  "- name: local",
  "  user: {}",
].join("\n");

const folders: string[] = [];
const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => closeServer(server)));
  folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true }));
});

describe("cluster-agent claim header", () => {
  it(
    "sends x-floor-cluster with FLOOR_CLUSTER_ID on POST /events/claim",
    async () => {
      const headers = await captureClaimHeaders(CLUSTER_ID);

      expect(headers["x-floor-cluster"]).toBe(CLUSTER_ID);
    },
    TEST_TIMEOUT_MS,
  );
});

async function captureClaimHeaders(clusterId: string): Promise<IncomingHttpHeaders> {
  const { server, port, claimHeaders } = await startClaimCaptureServer();
  servers.push(server);
  const { child, stderr } = startClusterAgent(port, clusterId);

  try {
    return await waitForClaim(claimHeaders, child, stderr);
  } finally {
    await stopChild(child);
  }
}

function startClaimCaptureServer(): Promise<{ server: Server; port: number; claimHeaders: Promise<IncomingHttpHeaders> }> {
  let resolveClaim: (headers: IncomingHttpHeaders) => void;
  const claimHeaders = new Promise<IncomingHttpHeaders>((resolve) => {
    resolveClaim = resolve;
  });

  const server = createServer((request, response) => {
    if (request.method !== "POST" || request.url !== "/events/claim") {
      answerOther(request.method, request.url, response);

      return;
    }

    resolveClaim(request.headers);
    response.writeHead(HTTP_NO_CONTENT);
    response.end();
  });

  return new Promise((resolve) => {
    server.listen(0, LOOPBACK_HOST, () => {
      const address = server.address() as AddressInfo;

      resolve({ server, port: address.port, claimHeaders });
    });
  });
}

function answerOther(method: string | undefined, url: string | undefined, response: ServerResponse): void {
  const statusCode = method === "PUT" && url?.startsWith("/clusters/") ? HTTP_NO_CONTENT : HTTP_NOT_FOUND;

  response.writeHead(statusCode);
  response.end();
}

function startClusterAgent(port: number, clusterId: string): { child: ChildProcess; stderr: () => string } {
  const home = mkdtempSync(join(tmpdir(), "cluster-agent-header-"));
  folders.push(home);
  const kubeconfig = join(home, "kubeconfig");
  writeFileSync(kubeconfig, KUBECONFIG_YAML, "utf8");

  const child = spawn(process.execPath, [entryPath], {
    env: {
      PATH: process.env.PATH ?? "",
      HOME: home,
      FLOOR_KUBECONFIG: kubeconfig,
      FLOOR_API_URL: `http://${LOOPBACK_HOST}:${port}`,
      FLOOR_CLUSTER_AGENT_TOKEN: "secret",
      FLOOR_CLUSTER_ID: clusterId,
      FLOOR_HEALTH_PORT: "0",
      FLOOR_CLAIM_IDLE_MS: String(CLAIM_WAIT_MS),
    },
    stdio: ["ignore", "ignore", "pipe"],
  });

  let stderrText = "";
  child.stderr.on("data", (chunk: Buffer) => {
    stderrText += chunk.toString();
  });

  return { child, stderr: () => stderrText };
}

function waitForClaim(claimHeaders: Promise<IncomingHttpHeaders>, child: ChildProcess, stderr: () => string): Promise<IncomingHttpHeaders> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for POST /events/claim (stderr: ${stderr()})`)), CLAIM_WAIT_MS);

    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`cluster-agent exited with ${code} before claiming (stderr: ${stderr()})`));
    });

    claimHeaders.then(
      (headers) => {
        clearTimeout(timer);
        resolve(headers);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function stopChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();

  return new Promise((resolve) => {
    const killTimer = setTimeout(() => child.kill("SIGKILL"), KILL_GRACE_MS);

    child.once("close", () => {
      clearTimeout(killTimer);
      resolve();
    });
    child.kill("SIGTERM");
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
  });
}
