// The models this machine can run, built afresh from the CLIs, the agent files and the saved experiments.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { ModelCatalogStatus } from "@re-cinq/floor-contracts";
import { runProcess } from "@floor/agent-runner";
import { modelRowOf } from "../model-row.js";
import type { ModelRow, Request } from "../protocol.js";
import type { AgentView } from "../view.js";
import { isRecord, pricesOf } from "./agent-prices.js";
import { experimentFileOf, experimentsDirOf } from "./experiment-file.js";
import { catalogOf } from "./cluster-catalog.js";
import { cliStatesOf } from "./host-cli.js";
import type { Handler, StudioContext } from "./requests.js";

export type ModelsListRequest = Extract<Request, { type: "models.list" }>;

type Source = ModelRow["sources"][number];

const CODEX_LIST_TIMEOUT_MS = 10_000;
const SOURCE_ORDER: Source[] = ["cluster", "cli", "agent", "prices", "experiment"];

type Notes = Map<string, Set<Source>>;

export const modelsListHandler: Handler<ModelsListRequest> = {
  type: "models.list",
  handle: async (context, request) => {
    const cluster = clusterOf(request);
    const clis = cliStatesOf(context).map((cli) => ({ ...cli, found: cluster !== undefined || cli.found }));
    const agents = [...(await context.readCollection()).agents].sort((left, right) => left.name.localeCompare(right.name));
    const prices = firstPrices(agents);
    const slugs = clis.some((cli) => cli.name === "codex" && cli.found) ? await codexSlugs(context) : [];
    const notes = collectNotes(context, agents, slugs);
    const catalog = cluster === undefined ? undefined : await catalogOf(cluster);

    if (cluster !== undefined && catalog) for (const { id } of catalog.vendors.flatMap((entry) => entry.models)) note(notes, id, "cluster");

    const models = [...notes]
      .map(([model, held]) => {
        const row = modelRowOf({ model, sources: SOURCE_ORDER.filter((source) => held.has(source)), price: prices.get(model) }, clis);

        return cluster !== undefined && catalog && isUnoffered(catalog, row, held) ? { ...row, unavailable: `${cluster.cluster} does not offer it` } : row;
      })
      .sort(compareRows);

    return { clis, models };
  },
};

function clusterOf(request: ModelsListRequest): { floor: string; cluster: string } | undefined {
  return request.runs_on === undefined || request.runs_on === "local" ? undefined : request.runs_on;
}

/** A vendor the catalog names without an error offers only the models it lists; one it does not name, or names with an error, leaves its models as they are. */
function isUnoffered(catalog: ModelCatalogStatus, row: ModelRow, held: Set<Source>): boolean {
  if (row.unavailable || held.has("cluster")) return false;

  const entry = catalog.vendors.find(({ vendor }) => vendor === row.vendor);

  return entry === undefined || entry.error === "";
}

function collectNotes(context: StudioContext, agents: AgentView[], slugs: string[]): Notes {
  const notes: Notes = new Map();

  for (const slug of slugs) note(notes, slug, "cli");
  for (const model of agents.flatMap(agentModelNames)) note(notes, model, "agent");
  for (const model of agents.flatMap(pricesOf).map(([priced]) => priced)) note(notes, model, "prices");
  for (const model of experimentModels(context.collectionDir)) note(notes, model, "experiment");

  return notes;
}

/** The first agent by name that prices a model wins. */
function firstPrices(agents: AgentView[]): Map<string, ModelRow["price"]> {
  const prices = new Map<string, ModelRow["price"]>();

  for (const [model, price] of agents.flatMap(pricesOf)) if (!prices.has(model)) prices.set(model, price);

  return prices;
}

function compareRows(left: ModelRow, right: ModelRow): number {
  if (left.vendor !== right.vendor) return left.vendor < right.vendor ? -1 : 1;

  return left.model === right.model ? 0 : left.model < right.model ? -1 : 1;
}

/** The slugs `codex debug models` lists; none when it fails, times out or prints something else. */
async function codexSlugs(context: StudioContext): Promise<string[]> {
  const lines: string[] = [];
  const running = runProcess({ command: ["codex", "debug", "models"], folder: context.collectionDir, env: context.runEnv }, ({ stream, text }) => {
    if (stream === "stdout") lines.push(text);
  });
  const timer = setTimeout(() => running.cancel(), codexListWaitOf(context));
  const ending = await running.done;

  clearTimeout(timer);
  if (ending.exitCode !== 0) return [];

  try {
    const printed: unknown = JSON.parse(lines.join("\n"));
    const models = isRecord(printed) && Array.isArray(printed.models) ? printed.models : [];

    return models.flatMap((entry) => (isRecord(entry) && entry.visibility === "list" && typeof entry.slug === "string" ? [entry.slug] : []));
  } catch {
    return [];
  }
}

function experimentModels(collectionDir: string): string[] {
  const root = experimentsDirOf(collectionDir);

  if (!existsSync(root)) return [];

  return readdirSync(root).flatMap((id) => {
    try {
      const stored: unknown = JSON.parse(readFileSync(experimentFileOf(collectionDir, id), "utf8"));
      const arms = isRecord(stored) && Array.isArray(stored.arms) ? stored.arms : [];

      return arms.flatMap((arm) => (isRecord(arm) && typeof arm.model === "string" ? [arm.model] : []));
    } catch {
      return [];
    }
  });
}

function note(notes: Notes, model: string, source: Source): void {
  notes.set(model, (notes.get(model) ?? new Set()).add(source));
}

function agentModelNames({ settings }: AgentView): string[] {
  return [settings.model, settings.model_fallback].filter((name): name is string => typeof name === "string");
}

/** How long `codex debug models` is given: the context's `waits.codexListMs`, 10 s when it names none. */
export function codexListWaitOf(context: StudioContext): number {
  return context.waits?.codexListMs ?? CODEX_LIST_TIMEOUT_MS;
}
