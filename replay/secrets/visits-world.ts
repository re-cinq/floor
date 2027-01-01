// One agent visit that names a secret: the floor, the real cluster agent and the kubelet that starts a pod once every key its Agent reads is there.
import type { CustomObjectsApi } from "@kubernetes/client-node";
import type { LineBody } from "@floor/store";
import { Sweeper } from "../../apps/api/src/engine/sweep.js";
import { repositorySecretName } from "../../apps/api/src/repository-secret.js";
import { ClusterAgentProcess } from "../cluster-agent/cluster-agent.js";
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";
import { SecretsKube } from "./secrets-kube.js";
import { BASE, KEY, SHOP_REPO } from "./secrets-floor.js";

export const CLUSTER = "internal";
export const REPOS: Record<string, string> = { shop: SHOP_REPO, vault: "github.com/re-cinq/vault" };
const LINE_ID = "replayed";
const STATION = "first";
const PAST_GRACE_MS = 600_000;
const ONE_NODE: LineBody = { entry: STATION, exit: "done", args: {}, nodes: [{ id: STATION, station: STATION }, { id: "done" }], edges: [{ from: STATION, to: "done", on: "success" }] };
const AGENT = { settings: { prompt: "Draft it.", image: "img:1", timeoutMinutes: 60, config: { secrets: [{ name: "NPM_TOKEN", ref: KEY }] } } };

export interface SecretRead {
  secret: string;
  ref: string;
}

export interface VisitStart {
  repo: string;
  keysIn: string[];
  olderSubsystem: boolean;
}

export interface StartedPod {
  repo: string;
}

/** The one visit of a run of the repository, opened by the loop. */
async function openedVisit({ definitions, runs, loop }: ReplayedFloor, repo: string): Promise<{ runId: string; visitId: string }> {
  await definitions.put("agent_definition", "drafter", AGENT);
  await definitions.put("station", STATION, { kind: "agent", agentDefinition: "drafter", outcomes: ["success", "failed"], needs: [], produces: [] });
  await definitions.put("line", LINE_ID, ONE_NODE);
  const { run } = await runs.start({ lineId: LINE_ID, repo: REPOS[repo] ?? null, startItems: {} });

  await loop.pass();
  const [visit] = await runs.visits(run.id);

  return { runId: run.id, visitId: visit!.id };
}

export class VisitsWorld {
  private agentClock = BASE;
  /** The pods the kubelet started, by the repository whose Secret each reads. */
  readonly pods: StartedPod[] = [];
  private opened!: { floor: ReplayedFloor; kube: SecretsKube; runId: string; visitId: string };
  private agent!: ClusterAgentProcess;

  get floor(): ReplayedFloor {
    return this.opened.floor;
  }

  get kube(): SecretsKube {
    return this.opened.kube;
  }

  get runId(): string {
    return this.opened.runId;
  }

  get visitId(): string {
    return this.opened.visitId;
  }

  static async open(backend: FloorBackend, start: VisitStart): Promise<VisitsWorld> {
    const world = new VisitsWorld();
    const floor = await backend.empty(() => new Date(BASE));
    const kube = new SecretsKube(() => world.agentClock);

    await world.cluster(floor, kube, start);
    world.opened = { floor, kube, ...(await openedVisit(floor, start.repo)) };

    return world;
  }

  private async cluster(floor: ReplayedFloor, kube: SecretsKube, { keysIn, olderSubsystem }: VisitStart): Promise<void> {
    kube.put("configmaps", { metadata: { name: "agent-subsystem-versions" }, data: { version: olderSubsystem ? "v0.22.0" : "v0.23.0" } });
    kube.putSecret("agent-secrets", { ANTHROPIC_API_KEY: "model-key" });
    keysIn.forEach((repo) => kube.putSecret(repositorySecretName(REPOS[repo]!), { [KEY]: "s3cret" }));
    const { result } = await call(floor, { method: "POST", url: "/clusters", payload: { id: CLUSTER, tags: ["kind:agent"] } });
    const { token } = result as { token: string };

    this.agent = new ClusterAgentProcess({ server: floor.server, kube, clusterId: CLUSTER, token, now: () => this.agentClock });
  }

  /** What each Agent of the cluster reads from the repository's Secrets. */
  private async agentsReading(): Promise<{ name: string; reads: SecretRead[] }[]> {
    const { items: launched } = (await (this.kube.customObjects as unknown as CustomObjectsApi).listNamespacedCustomObject({ namespace: this.kube.namespace, plural: "agents", group: "", version: "" })) as { items: { metadata: { name: string }; spec?: { secrets?: Partial<SecretRead>[] } }[] };

    return launched.map(({ metadata, spec }) => ({ name: metadata.name, reads: (spec?.secrets ?? []).filter((read): read is SecretRead => read.secret !== undefined) }));
  }

  private holds = ({ secret, ref }: SecretRead) => ref in this.kube.secret(secret);

  /** The agent claims and launches, or refuses. A pod starts where every key its Agent reads is there; where one is missing the Agent ends and the cluster agent says so. */
  async claim(): Promise<void> {
    await this.agent.tick();
    const agents = await this.agentsReading();
    const stuck = agents.filter(({ reads }) => !reads.every(this.holds));

    this.startPods(agents.filter(({ reads }) => reads.every(this.holds)));
    if (stuck.length === 0) return;
    stuck.forEach(({ name }) => this.kube.setStatus("agents", name, { phase: "Failed", completedAt: new Date(this.agentClock).toISOString() }));
    this.agentClock += PAST_GRACE_MS;
    await this.agent.tick();
    await this.floor.loop.pass();
  }

  private startPods(agents: { reads: SecretRead[] }[]): void {
    const repos = agents.flatMap(({ reads }) => reads.map(({ secret }) => Object.keys(REPOS).find((name) => repositorySecretName(REPOS[name]!) === secret)!));

    repos.slice(0, 1 - this.pods.length).forEach((repo) => this.pods.push({ repo }));
  }

  async cancel(): Promise<void> {
    await call(this.floor, { method: "POST", url: `/assembly-runs/${this.runId}/cancel`, payload: { reason: "by hand" } });
    await this.floor.loop.pass();
  }

  async sweep(): Promise<void> {
    await new Sweeper({ runs: this.floor.runs, events: this.floor.events, now: () => new Date(BASE) }).sweep();
    await this.floor.loop.pass();
  }

  readonly stop = () => this.agent.stop();
}
