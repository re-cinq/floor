// The cluster agent of apps/cluster-agent in a replay: its classes wired as its index.ts wires them, over an in-memory Kubernetes and the floor's own server. The real claim loop runs one turn per tick and rests between ticks.
import type { CustomObjectsApi } from "@kubernetes/client-node";
import type { Server } from "@hapi/hapi";
import { postHeldBody, runClaimLoop, type EndedVisits } from "@floor/agent-runner";
import { createFloorClient, createVisitClient, serviceToken, visitToken, type FloorClient } from "@re-cinq/floor-client";
import { DEFAULT_SECRET_NAME, KubeLauncher } from "../../apps/cluster-agent/src/kube/kube-launcher.js";
import { KubeAgentResourcesApi } from "../../apps/cluster-agent/src/kube/agent-resources.js";
import { KubeRecipeHolder } from "../../apps/cluster-agent/src/kube/kube-recipe-holder.js";
import { KubeSecretKeyWriter } from "../../apps/cluster-agent/src/kube/secret-writer.js";
import { KubeSecretKeyReader } from "../../apps/cluster-agent/src/kube/secret-reader.js";
import { KubeRepositorySecrets } from "../../apps/cluster-agent/src/kube/repository-secrets.js";
import { readSubsystemVersions } from "../../apps/cluster-agent/src/kube/subsystem-versions.js";
import { readModelCatalog } from "../../apps/cluster-agent/src/kube/model-catalog.js";
import { createSealingKeys } from "../../apps/cluster-agent/src/domain/sealing.js";
import { createSecretSync, type SecretSync } from "../../apps/cluster-agent/src/domain/secret-sync.js";
import { EventHolds } from "./event-holds.js";
import { chained, fetchThrough, passThrough, type AgentRequest, type Intercept } from "./floor-http.js";
import type { MemoryKube } from "./memory-kube.js";
import { deferred } from "./deferred.js";

const FLOOR_URL = "http://floor.test";

export interface ClusterAgentSettings {
  server: Server;
  kube: MemoryKube;
  clusterId: string;
  /** What FLOOR_CLUSTER_AGENT_TOKEN holds: the cluster's own token, or the service token. */
  token: string;
  /** FLOOR_CLUSTER_AGENT_TAGS; `cluster:<id>` is added as index.ts adds it. */
  tags?: string[];
  now: () => number;
  modelSecretKeys?: Record<string, string>;
  skillsTokenServer?: string;
  /** Left true, the agent holds recipes; false wires the loop with no recipe holder. */
  holdsRecipes?: boolean;
  /** Stands in front of the floor on every tick, before the tick's own. */
  intercept?: Intercept;
}

/** An event of a tick whose first matching request waits. */
export interface HeldEvent {
  id: string;
  name: string;
  payload: Record<string, unknown>;
  /** Lets the waiting request go on, through `then`, and resolves once the agent has settled the event. */
  release: (then?: Intercept) => Promise<void>;
}


interface Loop {
  stop: () => Promise<void>;
  /** Resolves when the loop has done one more turn and rests. */
  turn: () => Promise<void>;
}

export class ClusterAgentProcess {
  private loop: Loop | null = null;
  private intercept: Intercept = passThrough;
  private errors: unknown[] = [];
  private held = 0;
  private parts: ReturnType<typeof wired>;

  constructor(private readonly settings: ClusterAgentSettings) {
    this.parts = wired(settings, () => this.intercept);
  }

  /** The agent's own floor client, for a call the loop would not make now. */
  get floor(): FloorClient {
    return this.parts.floor;
  }

  get recipes(): KubeRecipeHolder {
    return this.parts.recipes;
  }

  get launcher(): KubeLauncher {
    return this.parts.launcher;
  }

  /** One turn of the claim loop: register when due, claim and handle, check the ended Agents, sweep when due. */
  async tick(intercept: Intercept = passThrough): Promise<void> {
    this.enforceNotHeld();
    this.stand(intercept);
    await this.running().turn();
    this.enforceClean();
  }

  /** A tick in which each claimed event waits at its first request that matches; every one of them must make such a request. */
  async tickHolding(matches: (request: AgentRequest) => boolean, intercept: Intercept = passThrough): Promise<HeldEvent[]> {
    this.enforceNotHeld();
    const holds = new EventHolds(matches);

    this.stand(chained(intercept, holds.intercept));
    const ticked = this.running().turn();

    await Promise.race([holds.allWaiting, ticked]);
    this.held = holds.events.length;
    if (this.held === 0) this.enforceClean();

    return holds.events.map((event, index) => ({
      ...event,
      release: async (then = passThrough) => {
        holds.open(index, then);
        await holds.settled(event.id);
        this.held -= 1;
        if (this.held > 0) return;
        await ticked;
        this.enforceClean();
      },
    }));
  }

  /** A new process: fresh sealing keys, and it registers and sweeps on its first tick. */
  async restart(): Promise<void> {
    await this.stop();
    this.parts = wired(this.settings, () => this.intercept);
  }

  /** One round of the secret sync, which index.ts runs beside the claim loop where FLOOR_REPOSITORY_SECRETS is 1. */
  async syncSecrets(intercept: Intercept = passThrough): Promise<void> {
    this.stand(intercept);
    await this.parts.secretSync.tick();
  }

  /** What the recipe watch tells the floor after an edit of a pushed recipe. */
  async reportHeld(definitionId: string): Promise<void> {
    const body = await this.parts.recipes.heldBodyOf(definitionId);

    if (body) await postHeldBody(this.parts, definitionId, body);
  }

  async stop(): Promise<void> {
    this.intercept = passThrough;
    await this.loop?.stop();
    this.loop = null;
  }

  private stand(intercept: Intercept): void {
    this.intercept = chained(this.settings.intercept ?? passThrough, intercept);
  }

  private enforceNotHeld(): void {
    if (this.held > 0) throw new Error("a tick of this agent is held: release it before the next");
  }

  private enforceClean(): void {
    const [error] = this.errors.splice(0);

    if (error) throw error;
  }

  private running(): Loop {
    return (this.loop ??= startLoop(this.settings, this.parts, (error) => this.errors.push(error)));
  }
}

function wired(settings: ClusterAgentSettings, intercept: () => Intercept) {
  const { kube, clusterId, modelSecretKeys, skillsTokenServer, now } = settings;
  const fetchFn = fetchThrough(settings.server, intercept);
  const floor: FloorClient = createFloorClient({ url: FLOOR_URL, token: serviceToken(settings.token), fetchFn });
  const resources = new KubeAgentResourcesApi(() => kube.customObjects as unknown as CustomObjectsApi, kube.namespace);
  const secretReader = new KubeSecretKeyReader(kube.namespace, () => kube.core);
  const readSubsystem = () => readSubsystemVersions(kube.core, kube.namespace);
  const recipes = new KubeRecipeHolder({ resources, modelSecretKeys, skillsTokenServer, now: () => kube.nextInstant() });
  const launcher = new KubeLauncher({
    resources,
    secrets: new KubeSecretKeyWriter(kube.namespace, () => kube.core),
    secretName: DEFAULT_SECRET_NAME,
    modelSecretKeys,
    skillsTokenServer,
    readKeys: (secretName) => secretReader.readKeys(secretName),
    readSubsystem,
  });
  const secretSync: SecretSync = createSecretSync({ clusterId, floor: floor.repositorySecrets, keys: createSealingKeys(), store: new KubeRepositorySecrets(kube.namespace, () => kube.core), now });
  const endedVisits: EndedVisits = {
    failEnded: ({ visitId, token, reason }) => createVisitClient({ url: FLOOR_URL, token: visitToken(token), visitId, fetchFn }).failEnded(reason),
  };

  return { floor, clusterId, recipes, launcher, secretSync, endedVisits, readSubsystem, readModels: () => readModelCatalog(kube.customObjects, kube.namespace) };
}

function startLoop(settings: ClusterAgentSettings, parts: ReturnType<typeof wired>, onError: (error: unknown) => void): Loop {
  let stopped = false;
  let resting = deferred<() => void>();
  let wake: (() => void) | null = null;
  const sleep = () => new Promise<void>((resume) => resting.resolve(resume));
  const ran = runClaimLoop({ ...loopDeps(settings, parts), sleep, running: () => !stopped, onError });

  const turn = async () => {
    const resume = wake;

    wake = null;
    resting = deferred();
    resume?.();
    wake = await Promise.race([resting.promise, ran.then(() => null)]);
  };

  return {
    turn,
    stop: async () => {
      stopped = true;
      wake?.();
      await ran;
    },
  };
}

// What index.ts hands the claim loop, beside what stops and rests it.
function loopDeps({ tags = ["kind:agent"], holdsRecipes = true, now }: ClusterAgentSettings, { floor, clusterId, launcher, endedVisits, readSubsystem, readModels, recipes }: ReturnType<typeof wired>) {
  return { floor, clusterId, launcher, endedVisits, readSubsystem, readModels, now, recipes: holdsRecipes ? recipes : undefined, tags: [...tags, `cluster:${clusterId}`] };
}
