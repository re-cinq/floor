// The floor and the cluster of a recipes replay: one definition, station and line for each visit, which is how one visit's dispatch is claimed alone, and the run of each.
import type { LineBody, StationBody } from "@floor/store";
import { call, type ReplayedFloor } from "../floor.js";

export const CLUSTER = "internal";
export const BASE_REPO = "github.com/re-cinq/floor";
export const SHOP_REPO = "github.com/re-cinq/shop";
export const BASE_IMAGE = "img:base";
export const SHOP_IMAGE = "img:shop";
export const PROMPT = "Draft version ";
export const GATEWAY_SERVER = "search";

const ASKING = { config: { mcp_servers: [{ name: GATEWAY_SERVER, transport: "http", url: "http://search.test/mcp", visit_token: { audience: "search", scopes: ["context:read"] } }] } };

export interface VisitSettings {
  version: number;
  repo: "none" | "shop";
  ownToken: boolean;
}

export const definitionOf = (count: number) => `visit-${count}`;
export const visitTag = (count: number) => `visit:${count}`;

export interface VisitRun {
  runId: string;
  visitId: string;
}

/** The definition of visit `count` at this version; a definition of the shop repository has a variant for it. */
export async function putDefinition(floor: ReplayedFloor, count: number, { version, repo, ownToken }: VisitSettings): Promise<void> {
  const settings = { model: "claude-sonnet-5-6", prompt: `${PROMPT}${version}.`, image: BASE_IMAGE, timeoutMinutes: 60, tags: [visitTag(count)], ...(ownToken ? ASKING : {}) };
  await floor.definitions.put("agent_definition", definitionOf(count), { settings, variants: repo === "shop" ? { [SHOP_REPO]: { image: SHOP_IMAGE } } : undefined });
}

export async function putVisit(floor: ReplayedFloor, count: number, settings: VisitSettings): Promise<void> {
  const name = definitionOf(count);
  const station: StationBody = { kind: "agent", agentDefinition: name, outcomes: ["success"], needs: [], produces: [] };
  const line: LineBody = { entry: "desk", exit: "done", args: {}, nodes: [{ id: "desk", station: name }, { id: "done" }], edges: [{ from: "desk", to: "done", on: "success" }] };

  await putDefinition(floor, count, settings);
  await floor.definitions.put("station", name, station);
  await floor.definitions.put("line", name, line);
}

export async function startVisit(floor: ReplayedFloor, count: number, { repo }: VisitSettings): Promise<VisitRun> {
  const { run } = await floor.runs.start({ lineId: definitionOf(count), repo: repo === "shop" ? SHOP_REPO : BASE_REPO, startItems: {} });

  await floor.loop.pass();
  const [visit] = await floor.runs.visits(run.id);

  return { runId: run.id, visitId: visit!.id };
}

/** The run is cancelled and the abort it queues is taken from the queue by nobody who acts on it. */
export async function loseAbort(floor: ReplayedFloor, runId: string, count: number): Promise<void> {
  await cancel(floor, runId);
  const { result } = await call(floor, { method: "POST", url: "/events/claim", payload: { tags: ["kind:agent", visitTag(count), `cluster:${CLUSTER}`], limit: 1 } });
  const [abort] = result as { id: string }[];

  await call(floor, { method: "POST", url: `/events/${abort!.id}/ack` });
}

export async function cancel(floor: ReplayedFloor, runId: string): Promise<void> {
  await call(floor, { method: "POST", url: `/assembly-runs/${runId}/cancel`, payload: { reason: "no longer needed" } });
  await floor.loop.pass();
}
