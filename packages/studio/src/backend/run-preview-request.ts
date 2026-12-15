// The request that shows what a run of one agent node would do, before it is started.
import { enforce } from "@re-cinq/floor-assembly-lines";
import { LOCAL_CLI_LAUNCHER_NAME } from "@floor/agent-runner";
import { extendedPrompt } from "@re-cinq/floor-pipeline";
import type { Effort, Request } from "../protocol.js";
import type { ModelPrice, StationBody } from "@re-cinq/floor-contracts";
import type { CollectionView, LineView, NodeView } from "../view.js";
import { runPreview, type RunPreview, type StationSettings } from "../run/run-preview.js";
import { pricesOf } from "./agent-prices.js";
import { homeExpanded } from "./expand-home.js";
import { nodeOf } from "./fixture-requests.js";
import type { Handler, StudioContext } from "./requests.js";
import { absentSourceBlockers } from "./sources-on-disk.js";

export type RunPreviewRequest = Extract<Request, { type: "run.preview" }>;

export const runPreviewHandler: Handler<RunPreviewRequest> = {
  type: "run.preview",
  handle: async (context, request) => (await previewFor(context, request)).preview,
};

export interface PreviewedNode {
  preview: RunPreview;
  station: StationBody;
  line: LineView;
  model: string;
  effort?: Effort;
  /** What the agent file says `model` costs, when it gives both an input and an output price. */
  price?: ModelPrice;
}

export async function previewFor(context: StudioContext, request: Omit<RunPreviewRequest, "id" | "type">): Promise<PreviewedNode> {
  return previewOf(await context.readCollection(), request, context.launcherNameFor);
}

export async function previewOf(collection: CollectionView, { line, node, fixture, folder, permission, model, effort }: Omit<RunPreviewRequest, "id" | "type">, launcherNameFor?: StudioContext["launcherNameFor"]): Promise<PreviewedNode> {
  const found = nodeOf(collection, line, node);

  enforce(found?.kind, `line ${line} has no node ${node}`);
  const { kind, outcomes, needs, produces, agentDefinition, resultRequired, agent } = found;
  const station = { kind, outcomes, needs, produces, agentDefinition, resultRequired };
  const settings = resolvedSettings(agent, model);
  const preview = runPreview({ station, prompt: promptOf(found).trimEnd(), settings, fixture, folder: folder && homeExpanded(folder), permission, effort, launcherName: registeredLauncherName(launcherNameFor, settings.model) });
  const absent = await absentSourceBlockers([...preview.copies, ...preview.links]);

  return { preview: { ...preview, blockers: [...preview.blockers, ...absent] }, station, line: collection.lines.find(({ id }) => id === line) as LineView, model: settings.model ?? "", effort, price: priceOf(agent, settings.model) };
}

function priceOf(agent: NodeView["agent"], model: string | undefined): ModelPrice | undefined {
  return new Map(pricesOf({ settings: agent?.settings ?? {} })).get(model ?? "");
}

function resolvedSettings(agent: NodeView["agent"], override: string | undefined): StationSettings {
  const base = (agent?.settings ?? {}) as StationSettings;

  return { ...base, model: override || base.model };
}

function registeredLauncherName(launcherNameFor: StudioContext["launcherNameFor"] | undefined, model: string | undefined): string | undefined {
  const name = launcherNameFor?.(model);

  return name === LOCAL_CLI_LAUNCHER_NAME ? undefined : name;
}

function promptOf({ agent, extra }: NodeView): string {
  const base = agent?.prompt ?? "";

  return extra ? extendedPrompt(base, extra.text) : base;
}
