import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RunView, VisitView } from "@re-cinq/floor-contracts";
import { afterEach, beforeEach, vi } from "vitest";
import { startEmbeddedAgents } from "./embedded-agents.js";
import { type EmbeddedFloor, startEmbeddedFloor } from "./embedded-floor.js";
import { LOCAL_HOST, readJson, SERVICE_TOKEN, startAgentRun, vacantPort, VISIT_TOKEN_SECRET, visitsOf } from "./embedded-floor.fixtures.js";
import { fakeClaudeScratch } from "./studio.fixtures.js";

const IDLE_MS = 20;
const WAIT_TIMEOUT_MS = 8000;

type AgentsOptions = Parameters<typeof startEmbeddedAgents>[0];
type EmbeddedAgents = ReturnType<typeof startEmbeddedAgents>;

export interface AgentsRig {
  floor: EmbeddedFloor;
  root: string;
  warnings: string[];
  start: (overrides?: Partial<AgentsOptions>) => EmbeddedAgents;
  installFakeClaude: (lingerMs: number) => void;
  waitFor: (what: string, isDone: () => boolean | Promise<boolean>) => Promise<void>;
  vacantUrl: () => Promise<string>;
  startAgentRun: () => Promise<string>;
  visitsOf: (runId: string) => Promise<VisitView[]>;
  runOf: (runId: string) => Promise<RunView>;
  pidOf: (visitId: string) => Promise<number>;
}

export function useAgentsRig(): AgentsRig {
  const scratches: string[] = [];
  const agents: EmbeddedAgents[] = [];
  const rig = {} as AgentsRig;

  beforeEach(async () => {
    const stateFolder = mkdtempSync(join(tmpdir(), "embedded-agents-state-"));
    scratches.push(stateFolder);
    rig.root = mkdtempSync(join(tmpdir(), "embedded-agents-root-"));
    scratches.push(rig.root);
    rig.warnings = [];
    rig.floor = await startEmbeddedFloor({ stateFolder, port: await vacantPort(), serviceToken: SERVICE_TOKEN, visitTokenSecret: VISIT_TOKEN_SECRET });
    Object.assign(rig, rigActions(rig, agents, scratches));
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await Promise.all(agents.splice(0).map((running) => running.stop()));
    await rig.floor.stop();
    scratches.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true }));
  });

  return rig;
}

function rigActions(rig: AgentsRig, agents: EmbeddedAgents[], scratches: string[]): Omit<AgentsRig, "floor" | "root" | "warnings"> {
  return {
    start: (overrides = {}) => {
      const running = startEmbeddedAgents({
        floorUrl: rig.floor.url,
        serviceToken: SERVICE_TOKEN,
        root: rig.root,
        permission: "acceptEdits",
        gitAndGh: false,
        checkouts: {},
        onWarning: (message) => rig.warnings.push(message),
        timings: { idleMs: IDLE_MS, maxIdleMs: IDLE_MS },
        ...overrides,
      });
      agents.push(running);

      return running;
    },
    installFakeClaude: (lingerMs) => scratches.push(installFakeClaude(lingerMs)),
    waitFor,
    vacantUrl: async () => `http://${LOCAL_HOST}:${await vacantPort()}`,
    startAgentRun: () => startAgentRun(rig.floor),
    visitsOf: (runId) => visitsOf(rig.floor, runId),
    runOf: async (runId) => (await readJson<{ run: RunView }>(rig.floor, `/assembly-runs/${runId}`)).run,
    pidOf: (visitId) => waitForPid(join(rig.root, visitId, "pid")),
  };
}

const waitFor: AgentsRig["waitFor"] = (what, isDone) =>
  vi.waitFor(
    async () => {
      if (!(await isDone())) throw new Error(`still waiting for ${what}`);
    },
    { timeout: WAIT_TIMEOUT_MS },
  );

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);

    return true;
  } catch {
    return false;
  }
}

function installFakeClaude(lingerMs: number): string {
  const resultLine = JSON.stringify({ type: "result", result: "LORE_NODE_RESULT: success", is_error: false });
  const script = `#!/usr/bin/env node\nrequire("node:fs").writeFileSync("pid", String(process.pid));\nconsole.log(${JSON.stringify(resultLine)});\nsetTimeout(() => process.exit(0), ${lingerMs});\n`;
  const { scratch, runEnv } = fakeClaudeScratch("embedded-agents-claude-", script);
  vi.stubEnv("PATH", runEnv.PATH);

  return scratch;
}

async function waitForPid(file: string): Promise<number> {
  let pid = 0;
  await waitFor("the pid", () => (pid = Number(readFileSync(file, "utf8"))) > 0);

  return pid;
}
