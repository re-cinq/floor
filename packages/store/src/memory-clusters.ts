// The clusters and what each holds, in memory, for runs with no database: its behaviour mirrors the SQL in clusters.ts and changes with it.

import { definitionHash, enforce } from "@re-cinq/floor-assembly-lines";
import {
  AGENT_DEFINITION_CHANGED,
  changedEvent,
  clusterTag,
  pendingChangeIds,
  presenceByDefinition,
  type ClusterRegistration,
  type ClusterHoldingRow,
  type ClusterIdentity,
  type ClusterListRow,
  type ClusterRegistry,
  type ClusterSnapshot,
  type ClusterVersionsRow,
  type DefinitionHolding,
  type RecordedHolding,
} from "./clusters.js";
import { isLive, type AgentPresence } from "./agent-presence.js";
import type { DefinitionCatalog, PutResult } from "./definitions.js";
import type { EventQueue } from "./events.js";
import { toJsonForm } from "./json-form.js";
import { compareText } from "./memory-collation.js";
import type { MemoryEventState } from "./memory-events.js";

export interface MemoryCluster extends Omit<ClusterVersionsRow, "lastSeenAt">, ClusterSnapshot {
  /** Missing on a cluster restored from a snapshot of an older floor, and read as `tags`. */
  registrableTags?: string[];
  tokenHash?: string;
  previousTokenHash?: string;
  pausedAt: Date | null;
  registeredAt: Date;
}

export type SeenCluster = MemoryCluster & { lastSeenAt: Date };

export interface MemoryHolding extends ClusterHoldingRow, DefinitionHolding {}

export interface MemoryClusterState {
  clusters: MemoryCluster[];
  holdings: MemoryHolding[];
}

export function createMemoryClusterState(): MemoryClusterState {
  return { clusters: [], holdings: [] };
}

/** The clusters seen within the live window at the moment given. */
export function liveClusters(state: MemoryClusterState, now: Date): SeenCluster[] {
  return state.clusters.filter((cluster): cluster is SeenCluster => isLive(cluster.lastSeenAt, now));
}

export interface MemoryClusterStoreDeps {
  state: MemoryClusterState;
  now: () => Date;
  definitions: DefinitionCatalog;
  events: EventQueue;
  eventState: MemoryEventState;
}

export class MemoryClusterStore implements ClusterRegistry {
  constructor(private readonly deps: MemoryClusterStoreDeps) {}

  async register(id: string, tags: string[], running: ClusterRegistration = {}): Promise<void> {
    const pausedAt = this.pausedAtOf(id);
    const existing = this.deps.state.clusters.find((cluster) => cluster.id === id);
    const registered: MemoryCluster = {
      registeredAt: this.deps.now(),
      ...existing,
      id,
      tags: [...tags],
      registrableTags: registrableAfter(existing, tags, running.byOwnToken ? [] : tags),
      build: running.build ?? null,
      subsystem: toJsonForm(running.subsystem ?? null),
      models: toJsonForm(running.models ?? null),
      paused: pausedAt !== null,
      pausedAt,
      lastSeenAt: this.deps.now(),
    };

    upsert(this.deps.state.clusters, registered, (cluster) => cluster.id === id);

    await this.queueMissing(id);
  }

  async create(id: string, tags: string[], tokenHash: string): Promise<boolean> {
    if (this.deps.state.clusters.some((cluster) => cluster.id === id)) return false;
    this.deps.state.clusters.push({ id, tags: [...tags], registrableTags: [...tags], build: null, subsystem: null, models: null, paused: false, pausedAt: null, registeredAt: this.deps.now(), lastSeenAt: null, tokenHash });

    return true;
  }

  async byTokenHash(tokenHash: string): Promise<ClusterIdentity | null> {
    const current = this.deps.state.clusters.find((cluster) => cluster.tokenHash === tokenHash);

    if (current) delete current.previousTokenHash;
    const found = current ?? this.deps.state.clusters.find((cluster) => cluster.previousTokenHash === tokenHash);

    return found ? { id: found.id, tags: [...found.tags], registrableTags: [...registrableOf(found)] } : null;
  }

  async rotateToken(id: string, tokenHash: string, options: { revokePrevious?: boolean } = {}): Promise<boolean> {
    const cluster = this.deps.state.clusters.find((candidate) => candidate.id === id);

    if (!cluster) return false;
    const previous = options.revokePrevious ? undefined : (cluster.previousTokenHash ?? cluster.tokenHash);

    cluster.tokenHash = tokenHash;
    cluster.previousTokenHash = previous;

    return true;
  }

  async remove(id: string): Promise<boolean> {
    const { state, eventState } = this.deps;
    const ownTag = clusterTag(id);

    for (const event of eventState.events.filter((candidate) => candidate.name === AGENT_DEFINITION_CHANGED && candidate.tags.length === 1 && candidate.tags[0] === ownTag)) {
      if (event.ackedAt === null && event.deadAt === null && event.droppedAt === null) {
        event.droppedAt = this.deps.now();
        event.dedupeKey = null;
      }
    }

    state.holdings = state.holdings.filter((holding) => holding.clusterId !== id);

    const before = state.clusters.length;

    state.clusters = state.clusters.filter((cluster) => cluster.id !== id);

    return state.clusters.length < before;
  }

  async putAgentDefinition(id: string, body: unknown, createdBy?: string): Promise<PutResult> {
    const put = await this.deps.definitions.put("agent_definition", id, body, createdBy);

    if (put.created) await this.fanOut(id, put.hash);

    return put;
  }

  async recordHolding(clusterId: string, definitionId: string, body: unknown): Promise<RecordedHolding> {
    this.requireRegistered(clusterId);
    const hash = definitionHash(body);
    const known = await this.deps.definitions.byHash("agent_definition", definitionId, hash);

    if (!known) await this.putAgentDefinition(definitionId, body, clusterTag(clusterId));
    this.writeHolding({ clusterId, definitionId, hash, body });

    return { hash, adopted: !known };
  }

  async recordRefusedHolding(clusterId: string, definitionId: string, body: unknown): Promise<void> {
    this.requireRegistered(clusterId);
    this.writeHolding({ clusterId, definitionId, hash: definitionHash(body), body });
  }

  private requireRegistered(clusterId: string): void {
    enforce(this.deps.state.clusters.some((cluster) => cluster.id === clusterId), `cluster "${clusterId}" is not registered`);
  }

  private writeHolding({ clusterId, definitionId, hash, body }: Omit<MemoryHolding, "appliedAt">): void {
    const held: MemoryHolding = { clusterId, definitionId, hash, body: toJsonForm(body), appliedAt: this.deps.now() };

    upsert(this.deps.state.holdings, held, (holding) => holding.clusterId === clusterId && holding.definitionId === definitionId);
  }

  async holdings(definitionId: string): Promise<ClusterHoldingRow[]> {
    const held = this.deps.state.holdings.filter((holding) => holding.definitionId === definitionId);

    return structuredClone(held.sort((left, right) => compareText(left.clusterId, right.clusterId))).map(({ clusterId, hash, body, appliedAt }) => ({ clusterId, hash, body, appliedAt }));
  }

  async liveVersions(): Promise<ClusterVersionsRow[]> {
    return structuredClone(sortedById(liveClusters(this.deps.state, this.deps.now()))).map(({ id, build, subsystem, models, paused, lastSeenAt }) => ({ id, build, subsystem, models, paused, lastSeenAt }));
  }

  async list(): Promise<ClusterListRow[]> {
    const now = this.deps.now();

    return structuredClone(sortedById(this.deps.state.clusters)).map(({ id, tags, registeredAt, lastSeenAt, paused, build, subsystem, models, tokenHash }) => ({
      id,
      tags,
      registeredAt,
      lastSeenAt,
      live: isLive(lastSeenAt, now),
      paused,
      build,
      subsystem,
      models,
      ownToken: tokenHash !== undefined,
    }));
  }

  async isPaused(id: string): Promise<boolean> {
    return this.pausedAtOf(id) !== null;
  }

  async pause(id: string): Promise<boolean> {
    return this.setPausedAt(id, this.deps.now());
  }

  async resume(id: string): Promise<boolean> {
    return this.setPausedAt(id, null);
  }

  private pausedAtOf(id: string): Date | null {
    return this.deps.state.clusters.find((cluster) => cluster.id === id)?.pausedAt ?? null;
  }

  private setPausedAt(id: string, pausedAt: Date | null): boolean {
    const cluster = this.deps.state.clusters.find((candidate) => candidate.id === id);

    if (!cluster) return false;
    cluster.pausedAt = pausedAt;
    cluster.paused = pausedAt !== null;

    return true;
  }

  async presence(): Promise<Record<string, AgentPresence>> {
    return presenceByDefinition({
      latest: await this.deps.definitions.listLatest("agent_definition"),
      clusters: structuredClone(sortedById(this.deps.state.clusters)),
      holdings: this.deps.state.holdings,
      now: this.deps.now(),
    });
  }

  private async fanOut(id: string, hash: string): Promise<void> {
    for (const cluster of sortedById(this.deps.state.clusters)) {
      await this.deps.events.enqueue(changedEvent(id, hash, cluster.id));
    }
  }

  private async queueMissing(clusterId: string): Promise<void> {
    const latest = await this.deps.definitions.listLatest("agent_definition");
    const held = new Map(this.deps.state.holdings.filter((holding) => holding.clusterId === clusterId).map((holding) => [holding.definitionId, holding.hash]));
    const pending = pendingChangeIds(this.deps.eventState.events, clusterId);
    const missing = latest.filter(({ id, hash }) => held.get(id) !== hash && !pending.has(id));

    for (const { id, hash } of missing) {
      await this.deps.events.enqueue(changedEvent(id, hash, clusterId));
    }
  }
}

function registrableOf(cluster: MemoryCluster): string[] {
  return cluster.registrableTags ?? cluster.tags;
}

function registrableAfter(existing: MemoryCluster | undefined, tags: string[], added: string[]): string[] {
  const held = existing ? registrableOf(existing) : tags;

  return [...new Set([...held, ...added])];
}

function upsert<Row>(rows: Row[], row: Row, isSame: (existing: Row) => boolean): void {
  const slot = rows.findIndex(isSame);

  rows.splice(slot === -1 ? rows.length : slot, slot === -1 ? 0 : 1, row);
}

function sortedById<Row extends { id: string }>(rows: Row[]): Row[] {
  return [...rows].sort((left, right) => compareText(left.id, right.id));
}
