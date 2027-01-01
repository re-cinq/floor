// One replay of the tokens: a floor on the replay's own clock with a dispatched visit of an agent that names a fallback and asks for a gateway token, and the run walking on from it. Briefs and ends go over the real routes.
import type { VisitBrief } from "@re-cinq/floor-contracts";
import type { LineBody, StationBody } from "@floor/store";
import { tickDispatcherUntilIdle } from "../../apps/api/src/test-fixtures.js";
import { SEARCH_MCP } from "../../apps/api/src/gateway-fixtures.js";
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";
import { LateReport } from "../agent-pods/walk-facts.js";
import { factsOf, visitExpiryOf, type BriefTokens, type ModelVisit } from "./tokens-facts.js";
import { refusedFacts } from "../dispatch/stop-facts.js";

const LINE: LineBody = {
  entry: "first",
  exit: "done",
  fail: "abandoned",
  args: {},
  nodes: [{ id: "first", station: "first" }, { id: "second", station: "second" }, { id: "done" }, { id: "abandoned" }],
  edges: [
    { from: "first", to: "second", on: "success" },
    { from: "first", to: "first", on: "failed", iterationMax: 1 },
    { from: "second", to: "done", on: "success" },
    { from: "second", to: "abandoned", on: "always" },
  ],
};

const STATION: StationBody = { kind: "agent", agentDefinition: "drafter", outcomes: ["success", "failed"], needs: [], produces: [{ name: "draft", kind: "value" }, { name: "notes", kind: "value" }] };

const SECOND: StationBody = { kind: "service", outcomes: ["success", "failed"], needs: [{ name: "draft", kind: "value" }, { name: "notes", kind: "value" }], produces: [] };

const AGENT = { settings: { model: "claude-sonnet-5-6", modelFallback: "gemini-3.1-flash-lite", prompt: "Draft it.", image: "img:1", timeoutMinutes: 60, config: { mcp_servers: [SEARCH_MCP] } } };

/** The line of the start no rule fires from, where a failed report settles the run. */
const ONE_NODE: LineBody = { entry: "first", exit: "done", args: {}, nodes: [{ id: "first", station: "first" }, { id: "done" }], edges: [{ from: "first", to: "done", on: "success" }] };

const AGENT_FAILED = { source: { agent: "drafter", pod: "agent-job-drafter" }, event: { kind: "lifecycle", phase: "agent", status: "failed", exitCode: 1 } };

const START = Date.parse("2026-01-01T00:00:00Z");
// Before the visit's deadline, and late enough that the 60 minutes of the second run end after it.
const FIRST_END_BEFORE_DEADLINE_MS = 2_700_000;
const PAST_EXPIRY_MS = 1000;
const ANSWERED = 200;
const TAKEN = 204;
const CLUSTER = "replay-cluster-agent";
const CLAIMED_AT_ONCE = 10;

const PRODUCED: Record<string, Record<string, string>> = { first: { draft: "text", notes: "text" } };

export class TokensReplay {
  private now = START;
  private readonly tokens = new Map<string, BriefTokens>();
  private floor!: ReplayedFloor;
  private runId = "";

  private constructor(
    private readonly replayed: ModelVisit,
    private readonly late: LateReport<ModelVisit>,
  ) {}

  static open(backend: FloorBackend, replayed: ModelVisit, settledReportLeft: string[]): Promise<TokensReplay> {
    return TokensReplay.on(backend, new TokensReplay(replayed, new LateReport(settledReportLeft)), LINE);
  }

  /** The start no rule fires from: the deadline is moved past the brief's token by hand, the visit reports, and the token's time passes. */
  static async outlived(backend: FloorBackend, replayed: ModelVisit): Promise<TokensReplay> {
    const replay = await TokensReplay.on(backend, new TokensReplay(replayed, new LateReport([])), ONE_NODE);

    await replay.outlive();

    return replay;
  }

  private static async on(backend: FloorBackend, replay: TokensReplay, line: LineBody): Promise<TokensReplay> {
    replay.floor = await backend.empty(() => new Date(replay.now));
    replay.runId = await startedRun(replay.floor, line);
    await claimDispatches(replay.floor);

    return replay;
  }

  async askBrief(visit: ModelVisit): Promise<void> {
    const visitId = await this.idOf(visit);
    const { statusCode, result } = await call(this.floor, { method: "GET", url: `/station-runs/${visitId}/brief` });

    if (statusCode !== ANSWERED) return;
    const { token, serverTokens } = result as VisitBrief;

    this.tokens.set(visitId, { visit: token, gateway: serverTokens?.search });
  }

  /** The pod of the first run posts its failure with the token of its brief. */
  async firstRunFails(visit: ModelVisit): Promise<void> {
    const visitId = await this.idOf(visit);

    const { deadline } = (await this.floor.runs.visits(this.runId)).find((each) => each.id === visitId)!;

    this.advanceTo(deadline!.getTime() - FIRST_END_BEFORE_DEADLINE_MS);
    const { statusCode } = await call(this.floor, { method: "POST", url: `/station-runs/${visitId}/sink`, payload: AGENT_FAILED }, this.tokens.get(visitId)?.visit);

    await this.processed(statusCode);
  }

  /** The open visit's deadline passes, and on the one clock so do those of the visits opened before it, which may end later. */
  async signedExpiryPasses(visit: ModelVisit): Promise<void> {
    if (!this.tokens.has(await this.idOf(visit))) throw new Error("no brief of the visit was asked");
    const expiries = [...this.tokens.values()].map((signed) => visitExpiryOf(signed.visit).getTime());

    this.advanceTo(Math.max(...expiries) + PAST_EXPIRY_MS);
  }

  private async outlive(): Promise<void> {
    await this.askBrief(this.replayed);
    const { runs } = this.floor;
    const visitId = await this.idOf(this.replayed);

    await runs.extendDeadline(visitId, new Date(visitExpiryOf(this.tokens.get(visitId)!.visit).getTime() + PAST_EXPIRY_MS));
    await runs.report(visitId, { outcome: "failed" });
    await this.signedExpiryPasses(this.replayed);
  }

  /** The open visit succeeds with what its node is to produce; on a cancelled run this is the late report. */
  async succeed(): Promise<void> {
    await this.reportOpen("success", PRODUCED);
  }

  /** The open visit fails; on a cancelled run this is the late report too. */
  async fail(): Promise<void> {
    await this.reportOpen("failed", {});
  }

  private async reportOpen(outcome: string, producedBy: typeof PRODUCED): Promise<void> {
    const [runName] = this.replayed.stationRun;
    const run = (await this.floor.runs.get(this.runId))!;
    const { nodeId, iteration } = (await this.floor.runs.visits(this.runId)).find((each) => each.report === null)!;

    await this.report(nodeId, outcome, producedBy[nodeId]);
    this.late.note(run, { stationRun: [runName, nodeId, iteration] });
  }

  async report(nodeId: string, outcome: string, produced: Record<string, string> = {}): Promise<void> {
    const { runs } = this.floor;
    const visit = (await runs.visits(this.runId)).find((each) => each.nodeId === nodeId && each.report === null)!;

    await runs.report(visit.id, { outcome, produced });
    // The dispatcher alone: past a visit's deadline a pass of the loop would also sweep it, which no rule here does.
    await tickDispatcherUntilIdle(this.floor);
    await claimDispatches(this.floor);
  }

  async cancel(): Promise<void> {
    await call(this.floor, { method: "POST", url: `/assembly-runs/${this.runId}/cancel`, payload: { reason: "a person gave it up" } });
    await tickDispatcherUntilIdle(this.floor);
  }

  async read() {
    const facts = await factsOf({ floor: this.floor, runId: this.runId, replayed: this.replayed, tokens: this.tokens });

    const [runName] = this.replayed.stationRun;
    const run = (await this.floor.runs.get(this.runId))!;

    return { ...facts, ...refusedFacts(runName, run), ...this.late.facts() };
  }

  private async idOf({ stationRun }: ModelVisit): Promise<string> {
    const [, nodeId, iteration] = stationRun;
    const visits = await this.floor.runs.visits(this.runId);

    return visits.find((each) => each.nodeId === nodeId && each.iteration === iteration)!.id;
  }

  private advanceTo(time: number): void {
    this.now = Math.max(this.now, time);
  }

  // The loop runs only for what the sink took: on a clock past the deadline it would also sweep the visit, which no rule here does.
  private async processed(statusCode: number): Promise<void> {
    const { loop } = this.floor;

    if (statusCode !== TAKEN) return;
    await loop.pass();
    await claimDispatches(this.floor);
  }
}

async function startedRun({ definitions, runs, loop }: ReplayedFloor, line: LineBody): Promise<string> {
  await Promise.all([definitions.put("line", "sample", line), definitions.put("station", "first", STATION), definitions.put("station", "second", SECOND), definitions.put("agent_definition", "drafter", AGENT)]);
  const { run } = await runs.start({ lineId: "sample", repo: "github.com/re-cinq/floor", startItems: {} });

  await loop.pass();

  return run.id;
}

// A dispatch nobody claims fails its visit once the replay's clock moves on.
async function claimDispatches({ events }: ReplayedFloor): Promise<void> {
  const dispatches = await events.claim({ names: ["station_run.dispatch"], tags: ["kind:agent", "kind:service"], limit: CLAIMED_AT_ONCE, claimedBy: CLUSTER });

  await Promise.all(dispatches.map((dispatch) => events.ack(dispatch.id, CLUSTER)));
}
