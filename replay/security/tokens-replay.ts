// One replay of the tokens: a floor on the replay's own clock with one dispatched visit of an agent that names a fallback and asks for a gateway token. Briefs and ends go over the real routes.
import type { VisitBrief } from "@re-cinq/floor-contracts";
import type { LineBody, StationBody } from "@floor/store";
import { SEARCH_MCP } from "../../apps/api/src/gateway-fixtures.js";
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";
import { factsOf, visitExpiryOf, type BriefTokens, type ModelVisit } from "./tokens-facts.js";

const LINE: LineBody = { entry: "first", exit: "done", args: {}, nodes: [{ id: "first", station: "first" }, { id: "done" }], edges: [{ from: "first", to: "done", on: "success" }] };

const STATION: StationBody = { kind: "agent", agentDefinition: "drafter", outcomes: ["success", "failed"], needs: [], produces: [] };

const AGENT = { settings: { model: "claude-sonnet-5-6", modelFallback: "gemini-3.1-flash-lite", prompt: "Draft it.", image: "img:1", timeoutMinutes: 60, config: { mcp_servers: [SEARCH_MCP] } } };

const AGENT_FAILED = { source: { agent: "drafter", pod: "agent-job-drafter" }, event: { kind: "lifecycle", phase: "agent", status: "failed", exitCode: 1 } };

const START = Date.parse("2026-01-01T00:00:00Z");
// Before the visit's deadline of 01:30, and late enough that the 60 minutes of the second run end after it.
const FIRST_END = Date.parse("2026-01-01T00:45:00Z");
const PAST_EXPIRY_MS = 1000;
const ANSWERED = 200;
const TAKEN = 204;
const CLUSTER = "replay-cluster-agent";

export class TokensReplay {
  private now = START;
  private tokens: BriefTokens | undefined;
  private floor!: ReplayedFloor;
  private ids!: { runId: string; visitId: string };

  private constructor(private readonly replayed: ModelVisit) {}

  static async open(backend: FloorBackend, replayed: ModelVisit): Promise<TokensReplay> {
    const replay = new TokensReplay(replayed);

    replay.floor = await backend.empty(() => new Date(replay.now));
    replay.ids = await dispatched(replay.floor);

    return replay;
  }

  async askBrief(): Promise<void> {
    const { statusCode, result } = await call(this.floor, { method: "GET", url: `/station-runs/${this.ids.visitId}/brief` });

    if (statusCode !== ANSWERED) return;
    const { token, serverTokens } = result as VisitBrief;

    this.tokens = { visit: token, gateway: serverTokens!.search! };
  }

  /** The pod of the first run posts its failure with the token of its brief. */
  async firstRunFails(): Promise<void> {
    this.advanceTo(FIRST_END);
    const { statusCode } = await call(this.floor, { method: "POST", url: `/station-runs/${this.ids.visitId}/sink`, payload: AGENT_FAILED }, this.tokens?.visit);

    await this.processed(statusCode);
  }

  async signedExpiryPasses(): Promise<void> {
    this.advanceTo(visitExpiryOf(this.tokens!.visit).getTime() + PAST_EXPIRY_MS);
  }

  /** The start no rule fires from: the deadline is moved past the brief's token by hand, the visit reports, and the token's time passes. */
  async outlive(): Promise<void> {
    await this.askBrief();
    const { runs } = this.floor;

    await runs.extendDeadline(this.ids.visitId, new Date(visitExpiryOf(this.tokens!.visit).getTime() + PAST_EXPIRY_MS));
    await runs.report(this.ids.visitId, { outcome: "failed" });
    await this.signedExpiryPasses();
  }

  read() {
    return factsOf({ floor: this.floor, ...this.ids, replayed: this.replayed, tokens: this.tokens });
  }

  private advanceTo(time: number): void {
    this.now = Math.max(this.now, time);
  }

  // The loop runs only for what the sink took: on a clock past the deadline it would also sweep the visit, which no rule here does.
  private async processed(statusCode: number): Promise<void> {
    const { loop } = this.floor;

    if (statusCode === TAKEN) await loop.pass();
  }
}

async function dispatched({ definitions, runs, loop, events }: ReplayedFloor) {
  await Promise.all([definitions.put("line", "sample", LINE), definitions.put("station", "first", STATION), definitions.put("agent_definition", "drafter", AGENT)]);
  const { run } = await runs.start({ lineId: "sample", repo: "github.com/re-cinq/floor", startItems: {} });

  await loop.pass();
  // A dispatch nobody claims fails its visit once the replay's clock moves on.
  const [dispatch] = await events.claim({ names: ["station_run.dispatch"], tags: ["kind:agent"], limit: 1, claimedBy: CLUSTER });

  await events.ack(dispatch!.id, CLUSTER);
  const [visit] = await runs.visits(run.id);

  return { runId: run.id, visitId: visit!.id };
}
