// What the floor's queue and the cluster's Kubernetes hold, said as the facts of the recipes model. A recipe is known by what is in its two resources, not by what a step meant to make.
import type { FloorEvent } from "@floor/store";
import { DISPATCH_EVENT } from "../../packages/assembly-lines/src/event-names.js";
import type { KubeObject } from "../cluster-agent/kube-objects.js";
import type { MemoryKube } from "../cluster-agent/memory-kube.js";
import type { ReplayedFloor } from "../floor.js";
import { unusedRecipes, type Listed } from "../../apps/cluster-agent/src/domain/recipe-sweep.js";
import { CLUSTER, PROMPT, SHOP_IMAGE, SHOP_REPO, definitionOf, type VisitRun, type VisitSettings } from "./recipes-floor.js";

export const TEN_MINUTES_MS = 600_000;
export const DAY_MS = 86_400_000;
const FAR_FUTURE = new Date("9999-01-01T00:00:00Z");
const RECIPE_LABEL = "floor.re-cinq.com/recipe";
const DEFINITION_LABEL = "floor.re-cinq.com/definition";
const HASH_ANNOTATION = "floor.re-cinq.com/definition-hash";

export type ModelSettings = { recipeSettings: [number, string] } | { ownSettings: [ModelSettings, number] };

interface DefinitionBody {
  settings: { prompt: string };
  variants?: Record<string, unknown>;
}

export interface World {
  floor: ReplayedFloor;
  kube: MemoryKube;
  now: () => number;
  runs: Map<number, VisitRun>;
  visits: Map<number, VisitSettings>;
  /** The visits whose definition a push is about. */
  pushes: number[];
}

export function modelSettings({ version, repo, ownToken }: VisitSettings, count: number): ModelSettings {
  const shared: ModelSettings = { recipeSettings: [version, repo] };

  return ownToken ? { ownSettings: [shared, count] } : shared;
}

interface RecipeSpec {
  prompt?: string;
  resources?: Record<string, Record<string, string | undefined>[] | undefined>;
  template?: { spec?: { containers?: { name?: string; image?: string }[] } };
}

const specOf = (object: KubeObject) => (object.spec ?? {}) as RecipeSpec;

/** What one recipe's Station and AgentDefinition run; a recipe that lacks one of them is said as no settings. */
export function settingsOfRecipe(world: World, name: string): ModelSettings | string {
  const station = world.kube.find("stations", name);
  const definition = world.kube.find("agentdefinitions", name);

  if (!station || !definition) return `half a recipe ${name}`;
  const { prompt = "" } = specOf(definition);
  const shared: ModelSettings = { recipeSettings: [Number(prompt.slice(PROMPT.length, -1)), imageOf(station) === SHOP_IMAGE ? "shop" : "none"] };
  const owner = tokenVisit(world, specOf(definition));

  return owner === null ? shared : { ownSettings: [shared, owner] };
}

function imageOf(station: KubeObject): string | undefined {
  const { template } = specOf(station);
  const { containers = [] } = template?.spec ?? {};

  return containers.find((container) => container.name === "agent")?.image;
}

/** The visit whose token key a recipe names, or null when no MCP server of it names one. */
function tokenVisit(world: World, { resources }: RecipeSpec): number | null {
  const servers = resources?.["mcp_servers"] ?? [];
  const named = servers.map((server) => server["headers_secret"]);
  const owner = [...world.runs].find(([, { visitId }]) => named.some((key) => key?.startsWith(`visit-${visitId}-`)));

  return owner ? owner[0] : null;
}

const ageMs = (world: World, object: KubeObject) => world.now() - Date.parse(object.metadata.creationTimestamp!);

export function recipeNames(world: World): string[] {
  const halves = [...world.kube.all("stations"), ...world.kube.all("agentdefinitions")].filter(({ metadata }) => metadata.labels?.[RECIPE_LABEL] === "true");

  return [...new Set(halves.map(({ metadata }) => metadata.name))];
}

export function countOfAgent(world: World, agentName: string): number {
  return [...world.runs].find(([, { visitId }]) => agentName === `floor-${visitId}`)![0];
}

export async function recipeFacts(world: World) {
  const { kube } = world;
  const agents = kube.all("agents");
  const settingsOfVisit = (count: number) => modelSettings(world.visits.get(count)!, count);
  const [dispatches, pushes] = await Promise.all([waitingDispatches(world), unpushed(world)]);

  return {
    clusterRecipe: recipeNames(world).map((name) => [CLUSTER, settingsOfRecipe(world, name), ageOf(world, name)]),
    recipeAgent: agents.map(({ metadata, spec }) => [CLUSTER, settingsOfRecipe(world, spec!.stationRef as string), countOfAgent(world, metadata.name)]),
    recipePushed: keptPushed(world).map(({ metadata }) => [CLUSTER, settingsOfRecipe(world, metadata.name)]),
    recipeVisitLeft: dispatches.map((count) => [CLUSTER, settingsOfVisit(count), count]),
    recipePushLeft: pushes.map((settings) => [CLUSTER, settings]),
  };
}

const listed = ({ metadata, spec }: KubeObject): Listed => ({ name: metadata.name, createdAt: metadata.creationTimestamp!, labels: metadata.labels, annotations: metadata.annotations, ref: spec?.agentDefRef as string });

/** The pushed recipes the agent's own sweep keeps once every recipe is old and no Agent runs one: the newest of each. */
function keptPushed({ kube }: World): KubeObject[] {
  const stations = kube.all("stations");
  const swept = unusedRecipes({ agentStationRefs: [], stations: stations.map(listed), definitions: [], now: FAR_FUTURE }).stations;

  return stations.filter(({ metadata }) => metadata.labels?.[DEFINITION_LABEL] && !swept.includes(metadata.name));
}

/** As old as its younger half. */
function ageOf(world: World, name: string): "young" | "old" {
  const halves = ["stations", "agentdefinitions"].flatMap((plural) => world.kube.find(plural, name) ?? []);

  return halves.every((half) => ageMs(world, half) >= TEN_MINUTES_MS) ? "old" : "young";
}

const isUnsettled = ({ ackedAt, deadAt, droppedAt }: FloorEvent) => !ackedAt && !deadAt && !droppedAt;

async function waitingDispatches(world: World): Promise<number[]> {
  const { events: queue } = world.floor;
  const waiting = await Promise.all(
    [...world.runs].map(async ([count, { runId }]) => {
      const events = await queue.listByRun(runId);

      return events.some((event) => event.name === DISPATCH_EVENT && isUnsettled(event)) ? [count] : [];
    }),
  );

  return waiting.flat();
}

/** The recipes of each pushed definition's latest version that the cluster has still to be given. */
async function unpushed(world: World): Promise<ModelSettings[]> {
  const left = await Promise.all([...new Set(world.pushes)].map((count) => unpushedOf(world, count)));

  return left.flat();
}

/** None once the floor knows the cluster to hold the latest version; before that, those no kept recipe is marked with. */
async function unpushedOf(world: World, count: number): Promise<ModelSettings[]> {
  const { definitions, clusters } = world.floor;
  const [latest, holdings] = await Promise.all([definitions.latest<DefinitionBody>("agent_definition", definitionOf(count)), clusters.holdings(definitionOf(count))]);

  if (holdings.some(({ clusterId, hash }) => clusterId === CLUSTER && hash === latest!.hash)) return [];
  const marked = keptPushed(world).filter(({ metadata }) => metadata.annotations?.[HASH_ANNOTATION] === latest!.hash);
  const held = marked.map(({ metadata }) => JSON.stringify(settingsOfRecipe(world, metadata.name)));

  return settingsOfBody(latest!.body).filter((settings) => !held.includes(JSON.stringify(settings)));
}

function settingsOfBody({ settings, variants = {} }: DefinitionBody): ModelSettings[] {
  const version = Number(settings.prompt.slice(PROMPT.length, -1));
  const repos = SHOP_REPO in variants ? ["none", "shop"] : ["none"];

  return repos.map((repo) => ({ recipeSettings: [version, repo] }));
}

export function finishedADayAgo(world: World): number[] {
  const agents = world.kube.all("agents");
  const finished = agents.filter((agent) => agent.status?.phase === "Succeeded" && ageMs(world, agent) >= DAY_MS);

  return finished.map(({ metadata }) => countOfAgent(world, metadata.name));
}
