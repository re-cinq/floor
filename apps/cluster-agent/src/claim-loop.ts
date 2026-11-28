// The pull loop: claim station_run.dispatch/abort events by tag, create a visit's Agent (and its recipe when new) or delete it, ack; claim this cluster's agent_definition.changed events and push the latest version's recipes; between ticks, register with the floor, fail the visits whose Agent ended without reporting, and sweep the recipes no Agent runs. See ../README.md for the abort-on-every-end judgement call.

import type { AgentResourcesApi } from "./kube/agent-resources.js";
import type { SecretKeyWriter } from "./kube/secret-writer.js";
import { buildAgentTriple } from "./domain/agent-triple.js";
import type { FloorClient } from "@re-cinq/floor-client";
import type { ClaimedEvent, ClusterRegistration, ModelCatalogStatus, SubsystemVersions } from "@re-cinq/floor-contracts";
import { backoffDelay, runPollLoop, type PollLoopDeps } from "./lib/poll-loop.js";
import { modelSecretKeyFor, type KeyByFamily } from "./domain/model-secret.js";
import { describeClaimTick, dueForLivenessLog } from "./domain/liveness.js";
import { heldBody, pushedRecipes } from "./domain/pushed-recipe.js";
import { gatewayTokenKeyPrefix, gatewayTokenKeys } from "./domain/gateway-token-keys.js";
import { NOTHING_REMEMBERED, toldOf, unreportedEnded, type EndedMemory, type EndedVisit } from "./domain/ended-agents.js";

export interface ClaimLoopDeps {
  floor: FloorClient;
  /** The id this cluster registers under; its own copy of a changed agent definition is tagged with it. */
  clusterId: string;
  resources: AgentResourcesApi;
  secrets: SecretKeyWriter;
  tags: string[];
  /** This agent's own build, sent on every register; "dev" when unset. */
  build?: string;
  /** The agent subsystem this cluster runs, sent on every register; null when unknown. */
  readSubsystem?: () => Promise<SubsystemVersions | null>;
  /** The model catalog this cluster publishes, sent on every register; null when unknown. */
  readModels?: () => Promise<ModelCatalogStatus | null>;
  secretName?: string;
  /** The model secrets this cluster holds, by model family, where they differ from the usual API keys. */
  modelSecretKeys?: KeyByFamily;
  claimLimit?: number;
  /** How long to rest after finding nothing, and the most that rest may grow to while nothing keeps coming. */
  idleMs?: number;
  maxIdleMs?: number;
  /** How long an Agent must have been finished before its visit is failed for not reporting, and how often the Agents are read for it. */
  endedGraceMs?: number;
  endedCheckMs?: number;
  sleep: (delayMs: number) => Promise<void>;
  running?: () => boolean;
  /** Told of what the loop survives: a floor it could not reach, a sweep that failed. */
  onError?: (error: unknown) => void;
  /** Epoch ms; defaults to `Date.now`, injectable so the liveness log's once-a-minute rate limit is testable without the wall clock. */
  now?: () => number;
}

export type ClaimTickOutcome =
  | { kind: "empty" }
  | { kind: "dispatched"; visitId: string }
  | { kind: "aborted"; visitId: string }
  /** The agent definition's latest version is what kube holds now, and the floor was told; `latest` null when the floor no longer has it. */
  | { kind: "pushed"; definitionId: string; latest: string | null }
  /** The visit had already reported, or was never there: nothing to run, and the dispatch is acked rather than tried again until it dies. */
  | { kind: "settled"; visitId: string; why: "reported" | "absent" }
  | { kind: "error"; message: string };

const DEFAULT_IDLE_MS = 5_000;
const DEFAULT_MAX_IDLE_MS = 60_000;
const DEFAULT_CLAIM_LIMIT = 10;
const DEFAULT_SECRET_NAME = "agent-secrets";
const SWEEP_EVERY_MS = 600_000;
/** Longer than the pod's supervisor takes to flush its last events at exit, so a report on its way arrives first. */
const DEFAULT_ENDED_GRACE_MS = 60_000;
const DEFAULT_ENDED_CHECK_MS = 60_000;
/** Well inside the floor's CLUSTER_LIVE_MINUTES, so a cluster that is up never reads as gone. */
const REGISTER_EVERY_MS = 60_000;

export const AGENT_DEFINITION_REPORTED = "agent_definition.reported";

export function tokenSecretKey(visitId: string): string {
  return `visit-${visitId}-token`;
}

/** The subsystem reads a `headers_secret` as a block of `Name: value` lines; a bare token has no colon, and is dropped without a word. */
export function authorizationHeader(token: string): string {
  return `Authorization: Bearer ${token}`;
}

export async function runClaimLoop(deps: ClaimLoopDeps): Promise<void> {
  const secretName = deps.secretName ?? DEFAULT_SECRET_NAME;
  const claimLimit = deps.claimLimit ?? DEFAULT_CLAIM_LIMIT;
  const now = deps.now ?? Date.now;
  let lastLoggedAt: number | null = null;
  let lastSweptAt: number | null = null;
  let lastRegisteredAt: number | null = null;
  const endedTiming = { graceMs: deps.endedGraceMs ?? DEFAULT_ENDED_GRACE_MS, checkMs: deps.endedCheckMs ?? DEFAULT_ENDED_CHECK_MS };
  let ended: EndedWatch = { checkedAt: null, memory: NOTHING_REMEMBERED };

  await runPollLoop<ClaimTickOutcome[]>({
    // The sweep runs after the tick's dispatches, never beside one, so it cannot remove a recipe a dispatch is about to use.
    tick: async () => {
      lastRegisteredAt = await registerIfDue(deps, lastRegisteredAt, now());
      const outcomes = await claimTick(deps, secretName, claimLimit);

      ended = await failEndedIfDue(deps, ended, { ...endedTiming, now: now() });
      lastSweptAt = await sweepIfDue(deps, lastSweptAt, now());

      return outcomes;
    },
    onOutcome: (outcomes) => {
      lastLoggedAt = logLivenessIfDue(outcomes, lastLoggedAt, now());
    },
    delayFor: (outcomes, idleTicks) =>
      outcomes.length === 0 ? backoffDelay(deps.idleMs ?? DEFAULT_IDLE_MS, idleTicks, deps.maxIdleMs ?? DEFAULT_MAX_IDLE_MS) : 0,
    isIdle: (outcomes) => outcomes.length === 0,
    sleep: deps.sleep,
    running: deps.running,
  } satisfies PollLoopDeps<ClaimTickOutcome[]>);
}

// A floor out of reach is told again on the next tick: registering is how the floor knows this cluster still holds what it reported.
async function registerIfDue(deps: ClaimLoopDeps, lastRegisteredAt: number | null, now: number): Promise<number | null> {
  if (lastRegisteredAt !== null && now - lastRegisteredAt < REGISTER_EVERY_MS) return lastRegisteredAt;

  try {
    const { clusters } = deps.floor;

    await clusters.register(deps.clusterId, await registrationOf(deps));

    return now;
  } catch (error) {
    deps.onError?.(error);

    return lastRegisteredAt;
  }
}

// What this cluster tells the floor on each register: its claim tags, its build, and the subsystem it runs.
async function registrationOf(deps: ClaimLoopDeps): Promise<ClusterRegistration> {
  const subsystem = (await deps.readSubsystem?.()) ?? null;

  const models = (await deps.readModels?.()) ?? null;

  return { tags: deps.tags, build: deps.build ?? "dev", subsystem, models };
}

async function sweepIfDue(deps: ClaimLoopDeps, lastSweptAt: number | null, now: number): Promise<number | null> {
  if (lastSweptAt !== null && now - lastSweptAt < SWEEP_EVERY_MS) return lastSweptAt;

  const { resources } = deps;

  await resources.sweep(new Date(now)).catch((error: unknown) => deps.onError?.(error));

  return now;
}

interface EndedWatch {
  checkedAt: number | null;
  memory: EndedMemory;
}

// The safety net under the pod's own report: an Agent that finished and whose visit is still open after the grace is failed, so the line's retry edge runs it again now and not at its deadline. Agents that cannot be listed are read again at the next check.
async function failEndedIfDue(deps: ClaimLoopDeps, watch: EndedWatch, when: { now: number; graceMs: number; checkMs: number }): Promise<EndedWatch> {
  const { now } = when;

  if (watch.checkedAt !== null && now - watch.checkedAt < when.checkMs) return watch;

  try {
    const { resources } = deps;
    const { due, memory } = unreportedEnded(await resources.agents(), watch.memory, when);

    return { checkedAt: now, memory: toldOf(memory, await toldToFloor(deps, due)) };
  } catch (error) {
    deps.onError?.(error);

    return { ...watch, checkedAt: now };
  }
}

// One at a time, so a restart beside many finished Agents is a trickle of requests. A visit the floor could not be told of is left to the next check.
async function toldToFloor(deps: ClaimLoopDeps, due: EndedVisit[]): Promise<string[]> {
  const told: string[] = [];

  for (const visit of due) {
    if (await failEnded(deps, visit)) told.push(visit.visitId);
  }

  return told;
}

// Failed whatever the phase: Succeeded says the pod exited 0, not that its result and files reached the floor. A visit that did report is the floor's 409, which is as done as a failure it took.
async function failEnded(deps: ClaimLoopDeps, visit: EndedVisit): Promise<boolean> {
  const { stationRuns } = deps.floor;

  try {
    const outcome = await stationRuns.failEnded(visit.visitId, `the agent ended (${visit.phase}) and its report never arrived`);

    if (outcome === "failed") console.warn(`[cluster-agent] visit ${visit.visitId}: its agent ended (${visit.phase}) and never reported; failed it`);

    return true;
  } catch (error) {
    deps.onError?.(error);

    return false;
  }
}

// At most once a minute (dueForLivenessLog), or 11+ hours of silence reads the same as wedged whether or not it is.
function logLivenessIfDue(outcomes: ClaimTickOutcome[], lastLoggedAt: number | null, now: number): number | null {
  if (!dueForLivenessLog(lastLoggedAt, now)) return lastLoggedAt;

  console.log(`[cluster-agent] alive, ${describeClaimTick(outcomes)}`);

  return now;
}

async function claimTick(
  deps: ClaimLoopDeps,
  secretName: string,
  claimLimit: number,
): Promise<ClaimTickOutcome[]> {
  const events = await claimed(deps, claimLimit);

  return Promise.all(events.map((event) => handle(deps, secretName, event)));
}

// A floor out of reach is a tick that found nothing, not the end of the agent: it starts before the floor on a fresh install, and outlives every restart of it.
async function claimed(deps: ClaimLoopDeps, claimLimit: number): Promise<ClaimedEvent[]> {
  try {
    const { events } = deps.floor;

    return await events.claim({ tags: deps.tags, limit: claimLimit });
  } catch (error) {
    deps.onError?.(error);

    return [];
  }
}

async function handle(
  deps: ClaimLoopDeps,
  secretName: string,
  event: ClaimedEvent,
): Promise<ClaimTickOutcome> {
  const floor = deps.floor;

  try {
    const outcome = await outcomeOf(deps, secretName, event);

    await floor.events.ack(event.id);

    return outcome;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const failed = floor.events.fail(event.id, message);

    await failed.catch(() => undefined);

    return { kind: "error", message };
  }
}

function outcomeOf(deps: ClaimLoopDeps, secretName: string, event: ClaimedEvent): Promise<ClaimTickOutcome> {
  if (event.name === "agent_definition.changed") return push(deps, event.payload.id);
  if (event.name === "station_run.dispatch") return dispatch(deps, secretName, event.payload.visitId);

  return abort(deps, secretName, event.payload.visitId);
}

// The latest version, read now, whatever the event named: a late or repeated event can never set a cluster back. Acked only once kube reads back that version.
async function push(deps: ClaimLoopDeps, definitionId: string): Promise<ClaimTickOutcome> {
  const { agentDefinitions } = deps.floor;
  const recipes = await agentDefinitions.recipes(definitionId);

  if (!recipes) return { kind: "pushed", definitionId, latest: null };

  for (const recipe of pushedRecipes(recipes, deps.modelSecretKeys)) {
    await deps.resources.applyRecipe(recipe);
  }

  const held = await deps.resources.heldRecipes(definitionId);

  if (!held.some((recipe) => recipe.hash === recipes.hash)) throw new Error(`kube does not hold agent definition ${definitionId} at ${recipes.hash}`);
  await reportHolding(deps, definitionId, held);

  return { kind: "pushed", definitionId, latest: recipes.hash };
}

/** Tells the floor what kube holds of one agent definition, a hand edit included; the floor adopts an edit as the newest version. */
export async function reportHolding(deps: Pick<ClaimLoopDeps, "floor" | "clusterId" | "resources">, definitionId: string, held?: Awaited<ReturnType<ClaimLoopDeps["resources"]["heldRecipes"]>>): Promise<void> {
  const body = heldBody(held ?? (await deps.resources.heldRecipes(definitionId)));

  if (!body) return;

  const { events } = deps.floor;

  await events.post({ name: AGENT_DEFINITION_REPORTED, payload: { clusterId: deps.clusterId, definitionId, body } });
}

async function dispatch(
  deps: ClaimLoopDeps,
  secretName: string,
  visitId: string,
): Promise<ClaimTickOutcome> {
  const { stationRuns } = deps.floor;
  const outcome = await stationRuns.brief(visitId);

  if (outcome.kind !== "brief") return { kind: "settled", visitId, why: outcome.kind };
  const brief = outcome.brief;

  if (!brief.settings) throw new Error(`station run "${visitId}" dispatched an agent with no settings, so there is no image to run`);
  const settings = brief.settings;
  // Before anything is written: a server that asks for a gateway token the brief does not carry fails the dispatch here, with no secret key and no pod.
  const gatewayTokens = gatewayTokenKeys({ visitId, servers: settings.mcpServers, serverTokens: brief.serverTokens });

  await deps.secrets.setKey(secretName, tokenSecretKey(visitId), authorizationHeader(brief.token));
  await writeGatewayTokens(deps, secretName, { visitId, entries: gatewayTokens.entries });
  const triple = buildAgentTriple({
    ...brief,
    visitId,
    tokenSecretKey: tokenSecretKey(visitId),
    visitToken: brief.token,
    gatewayTokenKeys: gatewayTokens.keyOf,
    modelSecretKey: brief.modelSecretKey ?? modelSecretKeyFor(settings.model, deps.modelSecretKeys),
    secretName,
    settings,
  });

  await deps.resources.apply(triple);

  return { kind: "dispatched", visitId };
}

// Replaced whole, so a dispatch delivered again holds the tokens of its newest brief and none of an earlier one. A visit no server of which asks costs the Secret no write.
async function writeGatewayTokens(deps: ClaimLoopDeps, secretName: string, tokens: { visitId: string; entries: Record<string, string> }): Promise<void> {
  if (Object.keys(tokens.entries).length === 0) return;

  await deps.secrets.replaceKeys(secretName, gatewayTokenKeyPrefix(tokens.visitId), tokens.entries);
}

async function abort(
  deps: ClaimLoopDeps,
  secretName: string,
  visitId: string,
): Promise<ClaimTickOutcome> {
  const secrets = deps.secrets;

  await deps.resources.delete(`floor-${visitId}`);
  await secrets.deleteKey(secretName, tokenSecretKey(visitId)).catch(() => undefined);
  await secrets.replaceKeys(secretName, gatewayTokenKeyPrefix(visitId), {}).catch(() => undefined);

  return { kind: "aborted", visitId };
}
