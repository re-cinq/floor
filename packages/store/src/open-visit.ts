// Resolution at open (docs/assembly_run_storage.md, "Resolution at open"): station, agent definition and variant, needs from the bag, conversation, failure context, deadline.

import type { BlobStorage } from "./blobs.js";
import { collectNeeds, itemNeed, type CollectReaders } from "./fan-needs.js";
import { forRepo } from "./repo-name.js";
import type { DefinitionCatalog } from "./definitions.js";
import { Refusal, VisitAlreadyOpen, enforce, previousErrorNeed, previousFailuresNeed, requireNode, visitIdsSincePersonActed } from "@re-cinq/floor-assembly-lines";
import type { VisitHistory } from "./visit-history.js";
import { buildWalkGraph } from "./walk-graph.js";
import { mergeAgentSettings, resolveNeeds } from "./resolve.js";
import type {
  AgentDefinitionBody,
  AgentSettings,
  Brief,
  Item,
  LineBody,
  LineNode,
  Run,
  StationBody,
  Visit,
} from "./types.js";

const QUEUE_WAIT_MINUTES = 30;
const DEFAULT_SERVICE_TIMEOUT_MINUTES = 30;
const MS_PER_MINUTE = 60_000;

export interface OpenRequest {
  run: Run;
  line: LineBody;
  nodeId: string;
  iteration: number;
  /** Which item of a fan-out this opens the body for. */
  branch?: number;
  requestedBy?: string;
}

export interface OpenContext {
  nodeId: string;
  iteration: number;
  branch: number | null;
  requestedBy: string | null;
  stationHash: string | null;
  agentDefinitionHash: string | null;
  agentId: string | null;
  brief: Brief;
  agentSettings: AgentSettings | null;
  resumedFrom: string | null;
  deadline: Date | null;
  dispatchTags: string[];
}

export interface OpenVisitDeps {
  history: VisitHistory;
  blobs: BlobStorage;
  definitions: DefinitionCatalog;
  now: () => Date;
  /** The store's own `visits(runId)`, oldest first. */
  visits(runId: string): Promise<Visit[]>;
  /** The same fold the store's own `bag()` exposes; injected so there is exactly one implementation of it. */
  bag(runId: string): Promise<Record<string, Item>>;
}

/** A node runs one iteration at a time: opening another while one is open is refused, in every store. */
export function enforceNoOtherOpenIteration(openVisit: Visit | null, opening: { nodeId: string; iteration: number }): void {
  if (openVisit && openVisit.iteration !== opening.iteration) throw new VisitAlreadyOpen(`node "${opening.nodeId}" already has an open visit, iteration ${openVisit.iteration}`);
}

interface ResolvedStation {
  id: string;
  hash: string;
  body: StationBody;
}

export class OpenVisitResolver {
  constructor(private readonly deps: OpenVisitDeps) {}

  async resolve(request: OpenRequest): Promise<OpenContext> {
    const node = requireNode(request.line, request.nodeId);

    if (!node.station) return markerContext(request);

    return this.resolveStationOpen(request, node);
  }

  private async resolveStationOpen(request: OpenRequest, node: LineNode): Promise<OpenContext> {
    const station = await this.stationRef(node.station!);
    const bag = await this.deps.bag(request.run.id);
    const visits = await this.deps.visits(request.run.id);
    const fanned = { ...itemNeed(request.line, node, request.branch, visits), ...(await collectNeeds({ line: request.line, node }, station.body, visits, this.collectReaders())) };
    const { needs: resolvedNeeds, missing } = resolveNeeds(
      station.body.needs,
      node.bind,
      { ...bag, ...fanned },
      await this.producedSincePerson(request, station.body, visits),
    );

    if (missing.length > 0) {
      throw new Refusal(`node "${node.id}": missing required need(s) ${missing.join(", ")}`);
    }

    return this.finishStationContext(request, station, resolvedNeeds);
  }

  private async producedSincePerson(request: OpenRequest, station: StationBody, visits: Visit[]): Promise<ReadonlySet<string> | undefined> {
    if (!station.needs.some((need) => need.fresh)) return undefined;
    if (request.requestedBy) return new Set();
    const graph = await buildWalkGraph(this.deps.definitions, request.run.lineId, request.line);

    return visitIdsSincePersonActed(graph, visits);
  }

  private async finishStationContext(
    request: OpenRequest,
    station: ResolvedStation,
    resolvedNeeds: Record<string, string>,
  ): Promise<OpenContext> {
    const { run, nodeId, iteration } = request;
    const settings = await this.resolveAgentSettings(station.body, run.repo);
    const fields = settingsFields(settings);

    if (settings) await this.injectFailureContext(run.id, nodeId, resolvedNeeds);
    const resumedFrom = await this.resolveConversation(run, nodeId, station.body);

    return {
      nodeId,
      iteration,
      branch: request.branch ?? null,
      requestedBy: request.requestedBy ?? null,
      stationHash: station.hash,
      agentDefinitionHash: fields.hash,
      agentId: station.body.agentDefinition ?? null,
      brief: { needs: resolvedNeeds, iteration },
      agentSettings: fields.body,
      resumedFrom,
      deadline: deadlineFor(station.body.kind, settings, this.deps.now()),
      dispatchTags: dispatchTagsFor(station, settings),
    };
  }

  private collectReaders(): CollectReaders {
    const { blobs } = this.deps;
    // Every branch of a fan-out ran the same station, so one open looks it up once.
    const stations = new Map<string, Promise<StationBody | undefined>>();

    const stationOf = (hash: string): Promise<StationBody | undefined> => {
      const known = stations.get(hash) ?? this.deps.definitions.byHashOnly<StationBody>("station", hash).then((row) => row?.body);

      stations.set(hash, known);

      return known;
    };

    return {
      produceKind: async (stationHash, name) => producedKind(stationHash ? await stationOf(stationHash) : undefined, name),
      blobText: async (hash) => {
        const blob = await blobs.get(hash);

        enforce(blob, `a collected file is gone: ${hash}`);

        return blob.bytes.toString("utf8");
      },
    };
  }

  private async stationRef(ref: string): Promise<ResolvedStation> {
    const [id, hash] = ref.split("@");
    const row = hash
      ? await this.deps.definitions.byHash<StationBody>("station", id!, hash)
      : await this.deps.definitions.latest<StationBody>("station", id!);

    enforce(row, `no station "${ref}"`);

    return { id: row.id, hash: row.hash, body: row.body };
  }

  private async resolveAgentSettings(
    station: StationBody,
    repo: string | null,
  ): Promise<{ hash: string; body: AgentSettings } | null> {
    if (station.kind !== "agent") return null;
    enforce(station.agentDefinition, `agent station has no agent_definition`);
    const row = await this.deps.definitions.latest<AgentDefinitionBody>("agent_definition", station.agentDefinition);

    enforce(row, `no agent definition "${station.agentDefinition}"`);
    const merged = mergeAgentSettings(row.body.settings, forRepo(row.body.variants, repo));

    return { hash: row.hash, body: merged };
  }

  private async injectFailureContext(runId: string, nodeId: string, needs: Record<string, string>): Promise<void> {
    const priorErrors = await this.deps.history.priorErrors(runId, nodeId);
    const previousError = previousErrorNeed(priorErrors[0]);
    const previousFailures = previousFailuresNeed(priorErrors);

    if (previousError !== undefined) needs.previous_error = previousError;
    if (previousFailures !== undefined) needs.previous_failures = previousFailures;
  }

  private async resolveConversation(run: Run, nodeId: string, station: StationBody): Promise<string | null> {
    if (station.conversation !== "continue") return null;

    return station.conversationKey
      ? this.resolveConversationByKey(run, nodeId, station.conversationKey)
      : this.deps.history.latestSession(run.id, nodeId);
  }

  private async resolveConversationByKey(run: Run, nodeId: string, key: string): Promise<string | null> {
    const bag = await this.deps.bag(run.id);
    const value = bagRef(bag, key);

    if (value === undefined) return null;
    const candidates = await this.deps.history.conversationCandidates(run.repo, nodeId);

    for (const candidate of candidates) {
      const candidateBag = await this.deps.bag(candidate.runId);

      if (bagRef(candidateBag, key) === value) return candidate.sessionRef;
    }

    return null;
  }
}

// A cast to Partial here, not the bag's own declared type: without noUncheckedIndexedAccess, `bag[key]` on a plain Record types as always-defined, which is not true of a bag a key may simply not be in.
function bagRef(bag: Record<string, Item>, key: string): string | undefined {
  const found = (bag as Partial<Record<string, Item>>)[key];

  return found?.ref;
}

function markerContext(request: OpenRequest): OpenContext {
  return {
    nodeId: request.nodeId,
    iteration: request.iteration,
    branch: request.branch ?? null,
    requestedBy: request.requestedBy ?? null,
    stationHash: null,
    agentDefinitionHash: null,
    agentId: null,
    brief: { needs: {}, iteration: request.iteration },
    agentSettings: null,
    resumedFrom: null,
    deadline: null,
    dispatchTags: [],
  };
}

interface SettingsFields {
  hash: string | null;
  body: AgentSettings | null;
}

function settingsFields(settings: { hash: string; body: AgentSettings } | null): SettingsFields {
  if (!settings) return { hash: null, body: null };

  return { hash: settings.hash, body: settings.body };
}

function deadlineFor(kind: StationBody["kind"], settings: { body: AgentSettings } | null, now: Date): Date | null {
  if (kind === "human") return null;
  const timeoutMinutes = settings?.body.timeoutMinutes ?? DEFAULT_SERVICE_TIMEOUT_MINUTES;

  return new Date(now.getTime() + (QUEUE_WAIT_MINUTES + timeoutMinutes) * MS_PER_MINUTE);
}

function dispatchTagsFor(station: ResolvedStation, settings: { body: AgentSettings } | null): string[] {
  if (station.body.kind === "agent") return ["kind:agent", ...(settings?.body.tags ?? [])];
  if (station.body.kind === "service") return [`station:${station.id}`];

  return [];
}

/** What a station produces `name` as; a value when it declares no such produce. */
function producedKind(station: StationBody | undefined, name: string): "value" | "file" {
  const produces = station?.produces ?? [];

  return produces.find((produce) => produce.name === name)?.kind ?? "value";
}
