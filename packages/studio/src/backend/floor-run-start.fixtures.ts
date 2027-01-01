import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CollectionFile } from "@re-cinq/floor-pipeline";
import { afterEach, beforeEach } from "vitest";
import { checkoutIn } from "./checkout.fixtures.js";
import { startEmbeddedFloor, type EmbeddedFloor } from "./embedded-floor.js";
import { readJson, SERVICE_TOKEN, VISIT_TOKEN_SECRET } from "./embedded-floor.fixtures.js";
import { vacantPort } from "../shell/vacant-port.fixtures.js";
import { agentMarkdown, lineYaml, WORKER_COLLECTION } from "./collection-view.fixtures.js";
import { collectionOnDisk } from "./studio.fixtures.js";
import { GREET_COLLECTION } from "./test-run.fixtures.js";

export interface FloorHolding {
  lines: string[];
  stations: string[];
  agentDefinitions: string[];
  runs: string[];
}

export interface FloorRig {
  floor: EmbeddedFloor;
  access: { url: string; token: string };
  collectionOf: (files: readonly CollectionFile[]) => string;
  fileWith: (text: string) => string;
  checkoutNamed: (name: string, origin?: string) => string;
  holding: () => Promise<FloorHolding>;
  refusedWith: (starting: Promise<unknown>) => Promise<{ refusal: string; held: FloorHolding }>;
}

export const NOTHING_HELD: FloorHolding = { lines: [], stations: [], agentDefinitions: [], runs: [] };

const BRIEF_LINE = `line:
  id: brief-line
  entry: read
  exit: done
  args:
    brief:
      kind: file
      subject: true
  nodes:
    - id: read
      station: reader
    - id: done
  edges:
    - from: read
      to: done
      on: success
stations:
  reader:
    description: A worker of yours reads the brief.
    kind: service
    outcomes:
      - success
    needs:
      - name: brief
        kind: file
    produces: []
`;

export const BRIEF_COLLECTION: readonly CollectionFile[] = [{ path: "brief-line/assembly-line.yaml", text: BRIEF_LINE }];

const NAME_ARG = "    name:\n      kind: value\n";

export const KEYED_GREET_COLLECTION: readonly CollectionFile[] = GREET_COLLECTION.slice(1).map((file) => ({ ...file, text: file.text.replace(NAME_ARG, `${NAME_ARG}      subject: true\n`) }));

export const UNKEYED_GREET_COLLECTION: readonly CollectionFile[] = GREET_COLLECTION.slice(1);

export const gitLineCollection = (argNames: readonly string[]): readonly CollectionFile[] => [
  {
    path: "flow/assembly-line.yaml",
    text: `line:
  id: flow
  entry: work
  exit: done
  args:
${argNames.map((name, index) => `    ${name}:\n      kind: git\n${index === 0 ? "      subject: true\n" : ""}`).join("")}  nodes:
    - id: work
      station: work
    - id: done
  edges:
    - from: work
      to: done
      on: success
stations:
  work:
    description: Works in the checkouts.
    kind: agent
    agent_definition: worker
    outcomes:
      - success
    needs:
${argNames.map((name) => `      - name: ${name}\n        kind: git\n        path: ${name}\n`).join("")}    produces: []
`,
  },
  { path: "flow/agents/worker.md", text: agentMarkdown("Work in the checkouts.") },
];

export const UNUSED_AGENT_WITHOUT_IMAGE: CollectionFile = { path: "flow/agents/spare.md", text: "---\ntimeout_minutes: 10\n---\nHelp out.\n" };

export const OTHER_LINE_WITH_UNSET_MCP_URL: readonly CollectionFile[] = [
  { path: "other-line/assembly-line.yaml", text: lineYaml("other-line", "auditor").replaceAll(/\bwork\b/g, "audit") },
  {
    path: "other-line/agents/auditor.md",
    text: agentMarkdown("Audit {ticket}.", "config:\n  mcp_servers:\n    - name: lore\n      transport: http\n      url: ${LORE_MCP_URL}\n"),
  },
];

export const OTHER_LINE_WITH_STATION_NAMED_WORK: readonly CollectionFile[] = [
  { path: "other-line/assembly-line.yaml", text: lineYaml("other-line", "auditor") },
  { path: "other-line/agents/auditor.md", text: agentMarkdown("Audit {ticket}.") },
];

const TEAM_GROUP: CollectionFile = { path: "floor-collection.yaml", text: "groups: [team]\n" };

export const inTeamGroup = (files: readonly CollectionFile[]): CollectionFile[] => [TEAM_GROUP, ...files.map((file) => ({ ...file, path: `team/${file.path}` }))];

export function useFloorRig(): FloorRig {
  const folders: string[] = [];
  const rig = {} as FloorRig;

  beforeEach(async () => {
    const stateFolder = mkdtempSync(join(tmpdir(), "floor-run-start-state-"));
    folders.push(stateFolder);
    rig.floor = await startEmbeddedFloor({ stateFolder, port: await vacantPort(), serviceToken: SERVICE_TOKEN, visitTokenSecret: VISIT_TOKEN_SECRET });
    Object.assign(rig, rigActions(rig, folders));
  });

  afterEach(async () => {
    await rig.floor.stop();
    folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true }));
  });

  return rig;
}

function rigActions(rig: FloorRig, folders: string[]): Omit<FloorRig, "floor"> {
  return {
    access: { url: rig.floor.url, token: SERVICE_TOKEN },
    collectionOf: (files) => {
      const dir = collectionOnDisk(files);
      folders.push(dir);

      return dir;
    },
    fileWith: (text) => {
      const dir = mkdtempSync(join(tmpdir(), "floor-run-start-file-"));
      folders.push(dir);
      writeFileSync(join(dir, "brief.md"), text);

      return join(dir, "brief.md");
    },
    checkoutNamed: (name, origin) => {
      const parent = mkdtempSync(join(tmpdir(), "floor-run-start-checkout-"));
      folders.push(parent);

      return checkoutIn(parent, name, origin);
    },
    holding: () => holdingOf(rig.floor),
    refusedWith: async (starting) => {
      const refusal = await starting.then(() => "was not refused", (error: Error) => error.message);

      return { refusal, held: await holdingOf(rig.floor) };
    },
  };
}

const EVERY_RUN = "?since=1970-01-01T00:00:00.000Z";

async function holdingOf(floor: EmbeddedFloor): Promise<FloorHolding> {
  const [lines, stations, agentDefinitions, runs] = await Promise.all(["assembly-lines", "stations", "agent-definitions", `assembly-runs${EVERY_RUN}`].map((route) => idsOn(floor, route)));

  return { lines, stations, agentDefinitions, runs };
}

async function idsOn(floor: EmbeddedFloor, route: string): Promise<string[]> {
  const { items: rows } = await readJson<{ items: Array<{ id: string }> }>(floor, `/${route}`);

  return rows.map(({ id }) => id).sort();
}

export const workerWithMcpUrlSetting = (): typeof WORKER_COLLECTION => [
  WORKER_COLLECTION[0],
  { path: "flow/agents/worker.md", text: agentMarkdown("Work {ticket}.", "config:\n  mcp_servers:\n    - name: lore\n      transport: http\n      url: ${LORE_MCP_URL}\n") },
];
