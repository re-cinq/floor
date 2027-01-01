// One replay of a redelivery: the real claim loop, one tick at a time and held at its first brief, and the real KubeLauncher over an apiserver that is a map.
import { createFloorClient, serviceToken } from "@re-cinq/floor-client";
import { runClaimLoop } from "../../packages/agent-runner/src/claim-loop.js";
import { KubeAgentResourcesApi } from "../../apps/cluster-agent/src/kube/agent-resources.js";
import { KubeLauncher } from "../../apps/cluster-agent/src/kube/kube-launcher.js";
import { agentNameOf } from "../../apps/cluster-agent/src/domain/agent-triple.js";
import type { FloorEvent } from "../../packages/store/src/events.js";
import { SERVICE_TOKEN, type FloorBackend, type ReplayedFloor } from "../floor.js";
import { FakeApiserver } from "./fake-apiserver.js";
import { injectInto } from "./inject.js";
import { ATTEMPTS_SPENT } from "./late-calls-facts.js";
import { runEventsOf } from "./run-events.js";
import { stopFacts } from "./stop-facts.js";

const FLOOR_URL = "http://floor.test";
const NO_CONTENT = 204;

export type Visit = { stationRun: ["one", "replayed", number] };

export type Cluster = "empty" | "agent there";

interface Answer {
  losingFloor?: boolean;
  refusing?: boolean;
}

interface Opened {
  floor: ReplayedFloor;
  runId: string;
  visitId: string;
}

export class RedeliveryReplay {
  private clock = new Date("2026-01-01T00:00:00Z");
  private opened!: Opened;
  private readonly apiserver = new FakeApiserver();
  private readonly launcher = new KubeLauncher({
    resources: new KubeAgentResourcesApi(() => this.apiserver.api, "agents"),
    secrets: { setKey: async () => {}, deleteKey: async () => {}, replaceKeys: async () => {} },
    secretName: "agent-secrets",
  });
  private held: { release: () => void; ticked: Promise<void> } | null = null;
  private losingFloor = false;

  private constructor(private readonly visit: Visit) {}

  static async open(backend: FloorBackend, visit: Visit, cluster: Cluster): Promise<RedeliveryReplay> {
    const replay = new RedeliveryReplay(visit);
    const floor = await backend.empty(() => replay.clock);

    replay.opened = await openVisit(floor);
    await replay.spendAttempts();
    if (cluster === "agent there") await replay.launchOnce();

    return replay;
  }

  /** The dispatch has already failed every attempt but those the model leaves it. */
  private async spendAttempts(): Promise<void> {
    const { events } = this.opened.floor;

    for (let attempt = 0; attempt < ATTEMPTS_SPENT; attempt += 1) {
      const { id, availableAt } = await this.dispatch();

      if (availableAt > this.clock) this.clock = availableAt;
      await events.claim({ names: ["station_run.dispatch"], tags: ["kind:agent"], limit: 1, claimedBy: "east" });
      await events.fail(id, "the launch failed");
    }
  }

  /** The Agent an earlier delivery of the dispatch left behind, made by the same launcher. */
  private async launchOnce(): Promise<void> {
    const { visitId } = this.opened;
    const client = createFloorClient({ url: FLOOR_URL, token: serviceToken(SERVICE_TOKEN), fetchFn: this.fetchOver(async () => {}) });
    const outcome = await client.stationRuns.brief(visitId);

    if (outcome.kind !== "brief") throw new Error(`the floor ${outcome.kind} the brief`);
    await this.launcher.launch(visitId, outcome.brief);
  }

  /** One tick: a claimed dispatch waits at its first brief until it is answered. */
  async claim(): Promise<void> {
    const { availableAt } = await this.dispatch();

    if (availableAt > this.clock) this.clock = availableAt;
    if (this.held) return;
    let asked!: () => void;
    let release!: () => void;
    const askedBrief = new Promise<void>((resolve) => (asked = resolve));
    const gate = new Promise<void>((resolve) => (release = resolve));
    const ticked = this.tick(async () => {
      asked();
      await gate;
    });

    const isHeld = await Promise.race([askedBrief.then(() => true), ticked.then(() => false)]);

    if (isHeld) this.held = { release, ticked };
  }

  async answer({ losingFloor = false, refusing = false }: Answer): Promise<void> {
    const { held } = this;

    if (!held) return;
    this.held = null;
    this.losingFloor = losingFloor;
    if (refusing) this.apiserver.refuse();
    held.release();
    await held.ticked;
    this.apiserver.recover();
  }

  private tick(beforeFirstBrief: () => Promise<void>): Promise<void> {
    let turns = 0;

    return runClaimLoop({
      floor: createFloorClient({ url: FLOOR_URL, token: serviceToken(SERVICE_TOKEN), fetchFn: this.fetchOver(beforeFirstBrief) }),
      clusterId: "east",
      tags: ["kind:agent"],
      launcher: this.launcher,
      claimLimit: 1,
      logName: "replay",
      sleep: async () => {},
      running: () => turns++ === 0,
      onError: (error) => {
        throw error;
      },
    });
  }

  /** The client's HTTP, put into the floor's own server; a floor that is lost cannot be reached at the second ask of the brief. */
  private fetchOver(beforeFirstBrief: () => Promise<void>): typeof fetch {
    let asks = 0;

    return async (input, init) => {
      const request = new Request(input, init);
      const { pathname } = new URL(request.url);

      // A registered cluster is queued news of its definitions, which the model has none of and a claim of one would take first.
      if (pathname.startsWith("/clusters/")) return new Response(null, { status: NO_CONTENT });
      if (pathname.endsWith("/brief")) await this.askBrief(++asks, beforeFirstBrief);

      return injectInto(this.opened.floor, request);
    };
  }

  private async askBrief(ask: number, beforeFirstBrief: () => Promise<void>): Promise<void> {
    if (ask === 1) return beforeFirstBrief();
    if (this.losingFloor) throw new Error("the floor cannot be reached");
  }

  private async dispatch(): Promise<FloorEvent> {
    const posted = await this.opened.floor.events.listByRun(this.opened.runId);

    return posted.find((event) => event.name === "station_run.dispatch")!;
  }

  async read() {
    const { floor, runId, visitId } = this.opened;
    const [run, visit, posted] = await Promise.all([floor.runs.get(runId), floor.runs.visit(visitId), floor.events.listByRun(runId)]);
    const dispatch = posted.find((event) => event.name === "station_run.dispatch")!;
    const standing = standingOf(dispatch);
    const failed = dispatch.attempts - ATTEMPTS_SPENT;

    return {
      run: [["one", run!.lineId, run!.outcome === null ? "open" : { settled: run!.outcome }]],
      runEvent: runEventsOf(posted),
      ...stopFacts("one", run!),
      visitAbort: posted.filter((event) => event.name === "station_run.abort").map(() => this.visit),
      visit: [[this.visit, visit!.report?.outcome ?? "open"]],
      visitDispatch: [[this.visit, standing]],
      routingClaimedOpen: [this.visit].filter(() => dispatch.claimedBy !== null),
      dispatchClaim: standing === "claimed" ? [[this.visit, "clusterAgent"]] : [],
      failedLaunches: failed > 0 ? [[this.visit, failed]] : [],
      agentResource: Array.from({ length: this.apiserver.agents(agentNameOf(visitId)) }, () => this.visit),
    };
  }
}

function standingOf({ deadAt, ackedAt, claimedAt, attempts }: FloorEvent): string | { queuedAfter: number } {
  if (deadAt !== null) return "dead";
  if (ackedAt !== null) return "acked";
  if (claimedAt !== null) return "claimed";

  return attempts === ATTEMPTS_SPENT ? "queued" : { queuedAfter: attempts - ATTEMPTS_SPENT };
}

async function openVisit(floor: ReplayedFloor): Promise<Opened> {
  const { definitions, runs } = floor;

  await definitions.put("agent_definition", "drafter", { settings: { model: "claude-sonnet-5-6", prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 } });
  await definitions.put("station", "replayed", { kind: "agent", agentDefinition: "drafter", outcomes: ["success", "failed"], needs: [], produces: [] });
  await definitions.put("line", "replayed", { entry: "replayed", exit: "done", args: {}, nodes: [{ id: "replayed", station: "replayed" }, { id: "done" }], edges: [{ from: "replayed", to: "done", on: "success" }] });
  const { run } = await runs.start({ lineId: "replayed", repo: "r", startItems: {} });
  const { visit } = await runs.openVisit(run.id, "replayed", 1);

  return { floor, runId: run.id, visitId: visit.id };
}
