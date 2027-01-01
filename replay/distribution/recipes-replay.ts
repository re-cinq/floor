// One replay of the recipes: a floor with the visits of the start, and the real cluster agent over an in-memory Kubernetes.
import { ClusterAgentProcess } from "../cluster-agent/cluster-agent.js";
import { chained, claimingNothing, offeringOnly, withholdingRegistration } from "../cluster-agent/floor-http.js";
import { MemoryKube, type HeldCreate } from "../cluster-agent/memory-kube.js";
import { SERVICE_TOKEN, type FloorBackend } from "../floor.js";
import { DAY_MS, TEN_MINUTES_MS, finishedADayAgo, recipeFacts, recipeNames, settingsOfRecipe, type ModelSettings, type World } from "./recipes-facts.js";
import { CLUSTER, cancel, loseAbort, putDefinition, putVisit, startVisit, visitTag, type VisitSettings } from "./recipes-floor.js";

const START_MS = Date.parse("2026-01-01T00:00:00Z");
/** Past the minute after which the agent registers again, and well inside the ten minutes after which it sweeps. */
const REGISTERS_AGAIN_MS = 60_000;
/** Beyond an age by more than the instants the cluster's objects are made apart. */
const AND_SOME_MS = 1000;

export interface RecipesStart {
  visits: Map<number, VisitSettings>;
  /** The visits that run, and so have a station, a line and a run. */
  running: number[];
  launched: number[];
  /** The versions the cluster was told of one after another before the start, by their definition's visit. */
  history: { count: number; versions: number[] } | null;
  /** The version put after those, which the cluster has not been told of. */
  putSince: number | null;
  /** The push of the history stops after the recipe of the base settings. */
  heldAfterBase: boolean;
  pushes: number[];
  old: ModelSettings[];
  abandoned: number[];
}

const isUntagged = (tag: string) => !tag.startsWith("visit:") && !tag.startsWith("cluster:");

interface HeldPush {
  create: HeldCreate;
  ticked: Promise<void>;
}

export class RecipesReplay {
  private held: HeldPush | null = null;
  /** A second agent of the cluster, for what arrives while the first is at a held push. */
  private other: ClusterAgentProcess | null = null;

  private constructor(
    private readonly world: World,
    private readonly clock: { now: number },
    private readonly agent: ClusterAgentProcess,
    private readonly tags: string[],
  ) {}

  static async open(backend: FloorBackend, start: RecipesStart): Promise<RecipesReplay> {
    const clock = { now: START_MS };
    const world = await worldOf(backend, start, () => clock.now);
    const tags = ["kind:agent", ...[...start.visits.keys()].map(visitTag)];
    const replay = new RecipesReplay(world, clock, agentOf(world, tags), tags);

    // The agent starts, which registers and sweeps, before anything is there for it.
    await idle(replay.agent);
    if (start.heldAfterBase) await replay.startOther();
    await replay.arrange(start);

    return replay;
  }

  async stop(): Promise<void> {
    await this.releaseHeld();
    await this.agent.stop();
    await this.other?.stop();
  }

  /** The agent claims this visit's dispatch and launches it. */
  async launch(count: number): Promise<void> {
    await this.free().tick(chained(offeringOnly((tag) => tag === "kind:agent" || tag === visitTag(count)), withholdingRegistration));
  }

  /** The visit's run is cancelled, and the agent claims the abort, where one waits. A visit with no Agent gets the abort's one call. */
  async abort(count: number): Promise<void> {
    const { runId, visitId } = this.world.runs.get(count)!;

    if (!this.world.kube.find("agents", `floor-${visitId}`)) return this.free().launcher.abort(visitId);
    await cancel(this.world.floor, runId);
    await this.free().tick(chained(offeringOnly((tag) => isUntagged(tag) || tag === `cluster:${CLUSTER}` || tag === visitTag(count)), withholdingRegistration));
  }

  async growOld(settings: ModelSettings): Promise<void> {
    const wanted = JSON.stringify(settings);
    const named = recipeNames(this.world).filter((name) => JSON.stringify(settingsOfRecipe(this.world, name)) === wanted);

    for (const name of named) this.age(name);
  }

  /** An agent sweeps when it starts: one more of the cluster's starts and stops, whatever the first is doing. */
  async sweep(): Promise<void> {
    const agent = agentOf(this.world, this.tags);

    await idle(agent);
    await agent.stop();
  }

  /** The push in hand goes on; or else the agent is due to register, the floor queues what the cluster lacks, and the agent claims and pushes it. */
  async push(): Promise<void> {
    if (this.held) return this.releaseHeld();
    this.clock.now += REGISTERS_AGAIN_MS;
    await this.agent.tick(offeringOnly((tag) => tag === `cluster:${CLUSTER}`));
    await this.world.floor.loop.pass();
  }

  async facts() {
    return { ...(await recipeFacts(this.world)), agentAbandoned: finishedADayAgo(this.world) };
  }

  private async startOther(): Promise<void> {
    this.other = agentOf(this.world, this.tags);
    await idle(this.other);
  }

  private free(): ClusterAgentProcess {
    return this.held ? this.other! : this.agent;
  }

  private async arrange(start: RecipesStart): Promise<void> {
    await this.tell(start);
    for (const count of start.launched) await this.launch(count);
    if (start.putSince !== null) await this.put(start.history!.count, start.putSince);
    for (const settings of start.old) await this.growOld(settings);
    for (const count of start.abandoned) await this.abandon(count);
  }

  private async tell({ history, heldAfterBase }: RecipesStart): Promise<void> {
    if (!history) return;
    const { count, versions } = history;

    for (const version of versions) {
      await this.put(count, version);
      await (heldAfterBase ? this.pushToVariant() : this.push());
    }
  }

  private async put(count: number, version: number): Promise<void> {
    await putDefinition(this.world.floor, count, { ...this.world.visits.get(count)!, version });
  }

  /** The agent's push waits where it makes the second recipe, the variant's. */
  private async pushToVariant(): Promise<void> {
    const create = this.world.kube.holdCreate("stations", 1);
    const ticked = this.push();

    await create.reached;
    this.held = { create, ticked };
  }

  private async releaseHeld(): Promise<void> {
    const { held } = this;

    if (!held) return;
    this.held = null;
    held.create.release();
    await held.ticked;
    await this.world.floor.loop.pass();
  }

  private async abandon(count: number): Promise<void> {
    const { runId, visitId } = this.world.runs.get(count)!;
    const name = `floor-${visitId}`;

    await loseAbort(this.world.floor, runId, count);
    this.world.kube.age("agents", name, DAY_MS + AND_SOME_MS);
    this.world.kube.setStatus("agents", name, { phase: "Succeeded", completedAt: new Date(this.clock.now - DAY_MS).toISOString() });
  }

  private age(name: string): void {
    this.world.kube.age("stations", name, TEN_MINUTES_MS + AND_SOME_MS);
    this.world.kube.age("agentdefinitions", name, TEN_MINUTES_MS + AND_SOME_MS);
  }
}

/** One turn of an agent that claims nothing and does not register: on its first, it starts and sweeps. */
const idle = (agent: ClusterAgentProcess) => agent.tick(chained(claimingNothing, withholdingRegistration));

function agentOf({ floor, kube, now }: World, tags: string[]): ClusterAgentProcess {
  return new ClusterAgentProcess({ server: floor.server, kube, clusterId: CLUSTER, token: SERVICE_TOKEN, tags, now });
}

/** The floor with the visits of the start dispatched, and the cluster with its model secret. */
async function worldOf(backend: FloorBackend, start: RecipesStart, now: () => number): Promise<World> {
  const floor = await backend.empty(() => new Date(now()));
  const kube = new MemoryKube(now);
  const runs: World["runs"] = new Map();

  kube.putSecret("agent-secrets", { ANTHROPIC_API_KEY: "model-key" });

  for (const count of start.running) {
    await putVisit(floor, count, start.visits.get(count)!);
    runs.set(count, await startVisit(floor, count, start.visits.get(count)!));
  }

  return { floor, kube, now, runs, visits: start.visits, pushes: start.pushes };
}
