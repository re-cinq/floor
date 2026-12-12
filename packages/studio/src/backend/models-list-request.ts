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

export const modelsListHandler: Handler<ModelsListRequest> = {
  type: "models.list",
  handle: async (context) => {
    const directories = hostPathOf(context).split(delimiter).filter((directory) => directory !== "");
    const clis = CLI_NAMES.map((name) => ({ name, found: directories.some((directory) => isExecutable(join(directory, name))) }));
    const found = new Map(clis.map(({ name, found: isFound }) => [name, isFound]));
    const agents = [...(await context.readCollection()).agents].sort((a, b) => a.name.localeCompare(b.name));
    const sources = new Map<string, Set<Source>>();
    const prices = new Map<string, ModelRow["price"]>();
    const note = (model: string, source: Source) => sources.set(model, (sources.get(model) ?? new Set()).add(source));

    for (const slug of found.get("codex") ? await codexSlugs(context) : []) note(slug, "cli");
    for (const { settings } of agents) {
      for (const key of ["model", "model_fallback"]) if (typeof settings[key] === "string") note(settings[key], "agent");
    }
    for (const agent of agents) {
      for (const [model, price] of pricesOf(agent)) {
        note(model, "prices");
        if (!prices.has(model)) prices.set(model, price);
      }
    }
    for (const model of experimentModels(context.collectionDir)) note(model, "experiment");

    const models = [...sources].map(([model, held]): ModelRow => {
      const vendor = vendorOf(model);
      const price = prices.get(model);
      const unavailable = unavailableReason(vendor, found);

      return {
        model,
        vendor,
        sources: SOURCE_ORDER.filter((source) => held.has(source)),
        ...(price && { price }),
        efforts: vendor === "claude" || vendor === "codex" ? EFFORTS : [],
        ...(unavailable && { unavailable }),
      };
    });

    models.sort((a, b) => (a.vendor === b.vendor ? (a.model < b.model ? -1 : a.model > b.model ? 1 : 0) : a.vendor < b.vendor ? -1 : 1));

    return { clis, models };
  },
};
