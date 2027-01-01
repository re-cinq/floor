import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RunPicks } from "@floor/agent-runner";
import type { RunView, VisitView } from "@re-cinq/floor-contracts";
import { afterEach, beforeEach, vi } from "vitest";
import { startEmbeddedAgents } from "./embedded-agents.js";
import type { EmbeddedFloor } from "./embedded-floor.js";
import { AGENT_STATION_BODY, LOCAL_HOST, readJson, SERVICE_TOKEN, startAgentRun, startFloorIn, visitsOf } from "./embedded-floor.fixtures.js";
import { vacantPort } from "../shell/vacant-port.fixtures.js";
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
  installFakeClaude: (lingerMs: number, cost?: { totalCostUsd: number; durationMs: number }) => void;
  waitFor: (what: string, isDone: () => boolean | Promise<boolean>) => Promise<void>;
  vacantUrl: () => Promise<string>;
  startAgentRun: (model?: string) => Promise<string>;
  visitsOf: (runId: string) => Promise<VisitView[]>;
  runOf: (runId: string) => Promise<RunView>;
  pidOf: (visitId: string, root?: string) => Promise<number>;
  tempRoot: () => string;
  picksWith: (root: string) => RunPicks;
}

export function useAgentsRig(): AgentsRig {
  const scratches: string[] = [];
  const agents: EmbeddedAgents[] = [];
  const rig = {} as AgentsRig;

  beforeEach(async () => {
    rig.root = scratchFolder(scratches, "embedded-agents-root-");
    rig.warnings = [];
    rig.floor = await startFloorIn(scratchFolder(scratches, "embedded-agents-state-"));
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

function scratchFolder(scratches: string[], prefix: string): string {
  const folder = mkdtempSync(join(tmpdir(), prefix));
  scratches.push(folder);

  return folder;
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
    installFakeClaude: (lingerMs, cost) => scratches.push(installFakeClaude(lingerMs, undefined, cost)),
    waitFor,
    vacantUrl: async () => `http://${LOCAL_HOST}:${await vacantPort()}`,
    startAgentRun: (model) => startAgentRun(rig.floor, SERVICE_TOKEN, AGENT_STATION_BODY, model),
    visitsOf: (runId) => visitsOf(rig.floor, runId),
    runOf: async (runId) => (await readJson<{ run: RunView }>(rig.floor, `/assembly-runs/${runId}`)).run,
    pidOf: (visitId, root = rig.root) => waitForPid(join(root, visitId, "pid")),
    tempRoot: () => scratchFolder(scratches, "embedded-agents-picked-root-"),
    picksWith: (root) => ({ root, permission: "acceptEdits", gitAndGh: false, checkoutOf: () => undefined }),
  };
}

export const waitFor: AgentsRig["waitFor"] = (what, isDone) =>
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

export function installFakeClaude(lingerMs: number, answerText?: string, cost?: { totalCostUsd: number; durationMs: number }): string {
  const resultLine = JSON.stringify({ type: "result", result: "LORE_NODE_RESULT: success", is_error: false, ...(cost && { total_cost_usd: cost.totalCostUsd, duration_ms: cost.durationMs }) });
  const writesAnswer = answerText === undefined ? "" : `fs.mkdirSync("out", { recursive: true });\nfs.writeFileSync("out/answer.md", ${JSON.stringify(answerText)});\n`;
  const script = `#!/usr/bin/env node\nconst fs = require("node:fs");\n${writesAnswer}fs.writeFileSync("pid", String(process.pid));\nconsole.log(${JSON.stringify(resultLine)});\nsetTimeout(() => process.exit(0), ${lingerMs});\n`;
  const { scratch, runEnv } = fakeClaudeScratch("embedded-agents-claude-", script);
  vi.stubEnv("PATH", runEnv.PATH);

  return scratch;
}

async function waitForPid(file: string): Promise<number> {
  let pid = 0;
  await waitFor("the pid", () => (pid = Number(readFileSync(file, "utf8"))) > 0);

  return pid;
}
