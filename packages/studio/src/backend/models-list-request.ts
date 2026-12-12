// The models this machine can run, built afresh from the CLIs, the agent files and the saved experiments.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { runProcess, vendorOf } from "@floor/agent-runner";
import type { ModelRow, Request } from "../protocol.js";
import type { AgentView } from "../view.js";
import { experimentFileOf, experimentsDirOf } from "./experiment-file.js";
import { hostPathOf, isExecutable } from "./host-cli.js";
import type { Handler, StudioContext } from "./requests.js";

export type ModelsListRequest = Extract<Request, { type: "models.list" }>;

type Source = ModelRow["sources"][number];
type CliName = "claude" | "codex" | "gemini";

const CLI_NAMES: CliName[] = ["claude", "codex", "gemini"];
const CODEX_LIST_TIMEOUT_MS = 10_000;
const EFFORTS: ModelRow["efforts"] = ["low", "medium", "high"];
const SOURCE_ORDER: Source[] = ["cli", "agent", "prices", "experiment"];

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

type Notes = Map<string, Set<Source>>;

export const modelsListHandler: Handler<ModelsListRequest> = {
  type: "models.list",
  handle: async (context) => {
    const directories = hostPathOf(context).split(delimiter).filter((directory) => directory !== "");
    const clis = CLI_NAMES.map((name) => ({ name, found: directories.some((directory) => isExecutable(join(directory, name))) }));
    const found = new Map(clis.map((cli) => [cli.name, cli.found]));
    const agents = [...(await context.readCollection()).agents].sort((left, right) => left.name.localeCompare(right.name));
    const prices = firstPrices(agents);
    const slugs = found.get("codex") ? await codexSlugs(context) : [];
    const notes = collectNotes(context, agents, slugs);
    const models = [...notes].map(([model, held]) => rowOf(model, held, prices.get(model), found)).sort(compareRows);

    return { clis, models };
  },
};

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

function rowOf(model: string, held: Set<Source>, price: ModelRow["price"], found: Map<string, boolean>): ModelRow {
  const vendor = vendorOf(model);
  const unavailable = unavailableReason(vendor, found);

  return {
    model,
    vendor,
    sources: SOURCE_ORDER.filter((source) => held.has(source)),
    ...(price && { price }),
    efforts: vendor === "claude" || vendor === "codex" ? EFFORTS : [],
    ...(unavailable && { unavailable }),
  };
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
  const timer = setTimeout(() => running.cancel(), CODEX_LIST_TIMEOUT_MS);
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

function pricesOf({ settings }: AgentView): [string, ModelRow["price"]][] {
  const prices = isRecord(settings.prices) ? settings.prices : {};

  return Object.entries(prices).flatMap(([model, entry]) => {
    const input = isRecord(entry) ? entry.input_per_million : undefined;
    const output = isRecord(entry) ? entry.output_per_million : undefined;

    return typeof input === "number" && typeof output === "number" ? [[model, { inputPerMillion: input, outputPerMillion: output }]] : [];
  });
}

function unavailableReason(vendor: string, found: Map<string, boolean>): string | undefined {
  if (vendor === "opencode" || vendor === "exec") return `Studio cannot run ${vendor} models`;

  return found.get(vendor) === false ? `${vendor} is not on the PATH` : undefined;
}

function note(notes: Notes, model: string, source: Source): void {
  notes.set(model, (notes.get(model) ?? new Set()).add(source));
}

function agentModelNames({ settings }: AgentView): string[] {
  return [settings.model, settings.model_fallback].filter((name): name is string => typeof name === "string");
}
