import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { vi } from "vitest";
import { startMemoryFloor, type RunningFloor } from "@floor/api/embed";
import { createMemoryStores, type MemoryStores } from "@floor/store";
import { createFloorClient, serviceToken, type FloorClient } from "@re-cinq/floor-client";
import type { AgentDefinitionBody, LineBody, RunView, StationBody } from "@re-cinq/floor-contracts";
import type { CollectionFile } from "@re-cinq/floor-pipeline";
import { agentMarkdown } from "./collection-view.fixtures.js";
import { CELL_LINE_YAML, NEWLINE, sendRequest } from "./experiment-run-cell.fixtures.js";
import { vacantPort } from "../shell/vacant-port.fixtures.js";
import type { FloorEntry } from "./floors-file.js";
import { collectionOnDisk, openClient, startedStudio, type Client } from "./studio.fixtures.js";

export const CLUSTER_ID = "east";
export const CLUSTER_FLOOR_NAME = "prod";
export const FLOOR_TOKEN_ENV = "CLUSTER_FLOOR_TEST_TOKEN";
export const SERVICE_TOKEN = "cluster-service-token";
export const VISIT_TOKEN_SECRET = "cluster-visit-token-secret";
export const REMOTE_REPO_URL = "https://github.com/acme/widgets.git";
export const START_SHA = "1111111111111111111111111111111111111111";
export const PUSH_PARAGRAPH = "When you are done, commit all your work and push it to the branch named in the need experiment_branch. Push nothing else.";

const BUDGET_USD = 10;
const FETCH_TIMEOUT_MS = 5000;
const FIRST_RECORD_TIME = "2026-12-13T10:00:01.000Z";
const CLAIM_WAIT_MS = 5000;
const CLAIM_POLL_MS = 25;
const MAX_WAIT_FRAMES = 50;

export interface ClusterFloorRig {
  floor: RunningFloor;
  stores: MemoryStores;
  client: FloorClient;
  url: string;
}

export interface ClaimedVisit {
  eventId: string;
  runId: string;
  visitId: string;
}

export interface ClusterRig {
  dir: string;
  client: Client;
  floorRig: ClusterFloorRig;
}

const CLUSTER_LINE_YAML = CELL_LINE_YAML.replace(`    repo:${NEWLINE}      kind: git`, `    repo:${NEWLINE}      kind: git${NEWLINE}      subject: true`);

export function clusterCollectionFiles(extra: CollectionFile[] = []): CollectionFile[] {
  return [
    { path: "flow/assembly-line.yaml", text: CLUSTER_LINE_YAML },
    { path: "flow/agents/worker.md", text: agentMarkdown("Work {ticket_path} in {repo_path} with {note}.", ["model: claude-sonnet-5-5", ""].join(NEWLINE)) },
    { path: "flow/agents/polisher.md", text: agentMarkdown("Polish {draft_path}.", ["model: claude-sonnet-5-5", ""].join(NEWLINE)) },
    ...extra,
  ];
}

export function singleNodeLineFiles(lineId: string, agentName = "spare", prompt = "Unused prompt."): CollectionFile[] {
  const yaml = [
    "line:",
    `  id: ${lineId}`,
    "  entry: step",
    "  exit: done",
    "  args: {}",
    "  nodes:",
    "    - id: step",
    "      station: extra",
    "    - id: done",
    "  edges:",
    "    - from: step",
    "      to: done",
    "      on: success",
    "stations:",
    "  extra:",
    "    description: Extra station.",
    "    kind: agent",
    `    agent_definition: ${agentName}`,
    "    outcomes: [success]",
    "    needs: []",
    "    produces: []",
    "",
  ].join(NEWLINE);

  return [
    { path: `${lineId}/assembly-line.yaml`, text: yaml },
    { path: `${lineId}/agents/${agentName}.md`, text: agentMarkdown(prompt, ["model: claude-sonnet-5-5", ""].join(NEWLINE)) },
  ];
}

export async function startMemoryClusterFloor(cleanups: Array<() => Promise<void>>): Promise<ClusterFloorRig> {
  const stores = createMemoryStores();
  const port = await vacantPort();
  const floor = await startMemoryFloor(stores, { port, serviceToken: SERVICE_TOKEN, visitTokenSecret: VISIT_TOKEN_SECRET, holder: "cluster-test", pollMs: 20 });

  cleanups.push(async () => {
    await floor.stop().catch(() => undefined);
  });

  return { floor, stores, client: createFloorClient({ url: floor.uri, token: serviceToken(SERVICE_TOKEN) }), url: floor.uri };
}

export function writeFloorsConfig(scratches: string[], floors: FloorEntry[]): string {
  const configDir = mkdtempSync(join(tmpdir(), "floor-studio-cluster-cfg-"));
  const studioDir = join(configDir, "floor-studio");

  scratches.push(configDir);
  mkdirSync(studioDir, { recursive: true });
  writeFileSync(join(studioDir, "floors.json"), JSON.stringify(floors, null, 2));
  vi.stubEnv("XDG_CONFIG_HOME", configDir);
  vi.stubEnv(FLOOR_TOKEN_ENV, SERVICE_TOKEN);

  return configDir;
}

export async function openClusterRig(
  scratches: string[],
  cleanups: Array<() => Promise<void>>,
  files: CollectionFile[] = clusterCollectionFiles(),
): Promise<ClusterRig> {
  const floorRig = await startMemoryClusterFloor(cleanups);

  return openStudioAgainstFloor(scratches, floorRig, files);
}

export async function openStudioAgainstFloor(
  scratches: string[],
  floorRig: ClusterFloorRig,
  files: CollectionFile[],
  floorUrl = floorRig.url,
): Promise<ClusterRig> {
  writeFloorsConfig(scratches, [{ name: CLUSTER_FLOOR_NAME, url: floorUrl, token_env: FLOOR_TOKEN_ENV }]);
  const dir = collectionOnDisk(files);

  scratches.push(dir);
  const studio = await startedStudio({ dir });

  return { dir, client: await openClient(studio.url, { token: studio.token }), floorRig };
}

export function briefForVisit(floorRig: ClusterFloorRig, visitId: string) {
  const briefs = floorRig.stores.briefs();

  return briefs.briefFor(visitId, floorRig.url);
}

export function writeClusterExperiment(
  dir: string,
  options: { id?: string; arms?: Array<{ model: string; effort?: string }>; parallel?: number } = {},
): { id: string; experiment: Record<string, unknown> } {
  const id = options.id ?? "alpha";
  const folder = join(dir, "experiments", id);

  mkdirSync(join(folder, "tasks"), { recursive: true });
  writeFileSync(join(folder, "tasks", "t-1.md"), `Fix the issue.${NEWLINE}`);
  const experiment = {
    id,
    line: "flow",
    station: "work",
    runs_on: { floor: CLUSTER_FLOOR_NAME, cluster: CLUSTER_ID },
    subject: { repo: REMOTE_REPO_URL, checks: [] },
    tasks: [{ id: "t-1", start_sha: START_SHA, needs: { ticket: { file: "tasks/t-1.md" }, repo: { git: "subject" }, note: { value: "be careful" } } }],
    arms: options.arms ?? [{ model: "claude-haiku-5-5" }],
    replicates: 1,
    parallel: options.parallel ?? 1,
    budget_usd: BUDGET_USD,
  };

  writeFileSync(join(folder, "experiment.json"), JSON.stringify(experiment, null, 2));

  return { id, experiment };
}

export async function uploadBlob(floorClient: FloorClient, content: string): Promise<string> {
  return (await floorClient.blobs.put(Buffer.from(content, "utf8"))).hash;
}

export async function claimNextVisit(floorClient: FloorClient, clusterId = CLUSTER_ID): Promise<ClaimedVisit> {
  const deadline = Date.now() + CLAIM_WAIT_MS;

  while (Date.now() < deadline) {
    const claimed = await floorClient.events.claim({ tags: ["kind:agent", `cluster:${clusterId}`], limit: 1 });
    const event = claimed.find(({ name }) => name === "station_run.dispatch");

    if (!event) {
      await new Promise((resolve) => setTimeout(resolve, CLAIM_POLL_MS));
      continue;
    }

    const { visitId } = event.payload as { visitId: string };
    const visit = await floorClient.stationRuns.get(visitId);

    await floorClient.events.ack(event.id);

    return { eventId: event.id, runId: visit?.runId ?? "", visitId };
  }

  throw new Error(`no station_run.dispatched event for cluster:${clusterId} within ${CLAIM_WAIT_MS} ms`);
}

export async function postVisitRecords(
  floorUrl: string,
  visitId: string,
  records: Array<{ kind: "log" | "turn" | "llm_call"; body: unknown; occurredAt?: string }>,
): Promise<void> {
  const base = Date.parse(FIRST_RECORD_TIME);
  const response = await fetch(`${floorUrl}/station-runs/${visitId}/records`, {
    method: "POST",
    headers: { authorization: `Bearer ${SERVICE_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({
      records: records.map((record, index) => ({ ...record, occurredAt: record.occurredAt ?? new Date(base + index * CLAIM_WAIT_MS).toISOString() })),
    }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!response.ok) throw new Error(`POST /station-runs/${visitId}/records returned ${response.status}: ${await response.text()}`);
}

export async function reportVisit(
  floorClient: FloorClient,
  claimed: Pick<ClaimedVisit, "runId" | "visitId">,
  report: { outcome: string; produced?: Record<string, string>; error?: string },
): Promise<void> {
  await floorClient.events.post({
    name: "station_run.reported",
    runId: claimed.runId,
    payload: { visitId: claimed.visitId, worker: `cluster:${CLUSTER_ID}`, report },
  });
}

export function listLines(floorClient: FloorClient): Promise<Array<{ id: string; body: LineBody }>> {
  return floorClient.lines.list();
}

export function listStations(floorClient: FloorClient): Promise<Array<{ id: string; body: StationBody }>> {
  return floorClient.stations.list();
}

export function listAgentDefinitions(floorClient: FloorClient): Promise<Array<{ id: string; body: AgentDefinitionBody }>> {
  return floorClient.agentDefinitions.list();
}

export async function getRun(floorClient: FloorClient, runId: string): Promise<RunView | null> {
  return (await floorClient.runs.get(runId))?.run ?? null;
}

export async function listRuns(floorUrl: string): Promise<RunView[]> {
  return (await createFloorClient({ url: floorUrl, token: serviceToken(SERVICE_TOKEN) }).runs.list({ since: new Date(0).toISOString() })).items;
}

export async function runCellRequest(
  client: Client,
  id: string,
  request: { experimentId: string; task: string; arm: string; replicate?: number },
): Promise<Record<string, unknown>> {
  return sendRequest(client, {
    id,
    type: "experiment.run_cell",
    experiment_id: request.experimentId,
    task: request.task,
    arm: request.arm,
    replicate: request.replicate ?? 1,
    permission: "bypass",
  });
}

export async function waitForCellFrame(client: Client, experimentId: string): Promise<Record<string, unknown>> {
  for (let count = 0; count < MAX_WAIT_FRAMES; count++) {
    const frame = await client.next();

    if (frame.type === "experiment.cell" && frame.experiment_id === experimentId) return frame.cell as Record<string, unknown>;
  }

  throw new Error(`no experiment.cell frame arrived for ${experimentId}`);
}

export async function runAndClaimClusterCell(
  rig: ClusterRig,
  request: { id: string; experimentId: string; task: string; arm: string; replicate?: number },
): Promise<{ reply: Record<string, unknown>; claimed: ClaimedVisit }> {
  const reply = await runCellRequest(rig.client, request.id, request);

  if (reply.type === "refused") throw new Error(`experiment.run_cell refused: ${String(reply.reason)}`);

  return { reply, claimed: await claimNextVisit(rig.floorRig.client) };
}
