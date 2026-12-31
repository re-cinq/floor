// One replay of the fallback: a floor on a fixed clock with one open visit of an agent that names a fallback, and the pods of its two runs posting their ends to the real sink route.
import type { LineBody, StationBody } from "@floor/store";
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";
import { factsOf, type ModelVisit } from "./fallback-facts.js";

const LINE: LineBody = {
  entry: "first",
  exit: "done",
  args: {},
  nodes: [{ id: "first", station: "first" }, { id: "second", station: "second" }, { id: "done" }],
  edges: [
    { from: "first", to: "second", on: "success" },
    { from: "first", to: "first", on: "failed", iterationMax: 1 },
    { from: "second", to: "done", on: "success" },
  ],
};

const AGENT_STATION: StationBody = { kind: "agent", agentDefinition: "drafter", outcomes: ["success", "failed"], needs: [], produces: [] };

const SERVICE_STATION: StationBody = { kind: "service", outcomes: ["success"], needs: [], produces: [] };

const AGENT = { settings: { model: "claude-sonnet-5-6", modelFallback: "gemini-3.1-flash-lite", prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 } };

const AGENT_FAILED = { kind: "lifecycle", phase: "agent", status: "failed", exitCode: 1 };

const FIRST_POD = "agent-job-drafter";

const FALLBACK_POD = "agent-job-drafter-fallback";

const TAKEN = 204;

const NOW = () => new Date("2026-01-01T00:00:00Z");

export class FallbackReplay {
  private firstEndTaken = false;

  private constructor(
    private readonly floor: ReplayedFloor,
    private readonly runId: string,
    private readonly replayed: ModelVisit,
    private sinkRepeatLeft: ModelVisit[],
  ) {}

  static async open(backend: FloorBackend, replayed: ModelVisit, sinkRepeatLeft: ModelVisit[]): Promise<FallbackReplay> {
    const floor = await backend.empty(NOW);

    return new FallbackReplay(floor, await startedRun(floor), replayed, sinkRepeatLeft);
  }

  /** The first run's pod posts its end: the first time, and again as the supervisor's retry. */
  async firstRunEnds(visit: ModelVisit): Promise<void> {
    const again = this.firstEndTaken;
    const taken = (await this.podPosts(visit, FIRST_POD)) === TAKEN;

    this.firstEndTaken ||= taken;
    if (again && taken) this.sinkRepeatLeft = [];
  }

  /** Both runs fail, and the supervisor's retry of the first end is still to come. */
  async bothRunsFail(): Promise<void> {
    await this.firstRunEnds(this.replayed);
    await this.fallbackRunEnds(this.replayed);
  }

  async fallbackRunEnds(visit: ModelVisit): Promise<void> {
    await this.podPosts(visit, FALLBACK_POD);
  }

  async read() {
    return { ...(await factsOf(this.floor, this.runId, this.replayed)), sinkRepeatLeft: this.sinkRepeatLeft };
  }

  private async podPosts(visit: ModelVisit, pod: string): Promise<number> {
    const { runs, loop } = this.floor;
    const [, nodeId, iteration] = visit.stationRun;
    const found = (await runs.visits(this.runId)).find((each) => each.nodeId === nodeId && each.iteration === iteration)!;
    const payload = { source: { agent: "drafter", pod }, event: AGENT_FAILED };
    const { statusCode } = await call(this.floor, { method: "POST", url: `/station-runs/${found.id}/sink`, payload });

    await loop.pass();

    return statusCode;
  }
}

async function startedRun({ definitions, runs, loop }: ReplayedFloor): Promise<string> {
  await Promise.all([definitions.put("line", "sample", LINE), definitions.put("station", "first", AGENT_STATION), definitions.put("station", "second", SERVICE_STATION), definitions.put("agent_definition", "drafter", AGENT)]);
  const { run } = await runs.start({ lineId: "sample", repo: "github.com/re-cinq/floor", startItems: {} });

  await loop.pass();

  return run.id;
}
