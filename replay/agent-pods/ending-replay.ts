// One replay of a pod's end: a floor with one open agent visit whose pod posts to the real sink and saves its conversation to the real route.
import { gzipSync } from "node:zlib";
import type { StationRunRecord } from "@floor/store";
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";
import { stopFacts } from "../dispatch/stop-facts.js";
import { walkEventFacts, modelOutcome } from "./walk-facts.js";

export type ModelVisit = { stationRun: ["one", "replayed", number] };

const NOW = () => new Date("2026-01-01T00:00:00Z");
const PAGE = { limit: 100 };
const RECORD_TYPES = { turn: "turn", llm_call: "llmCall", log: "log", produced: "produced", session: "session" } as const;
const ERRED_RESULT = { type: "result", result: "It broke.", is_error: true, total_cost_usd: 1.5, num_turns: 3 };

export type Conversation = "continue" | "new";

interface Opened {
  floor: ReplayedFloor;
  runId: string;
  visitId: string;
}

export class EndingReplay {
  private constructor(
    private readonly opened: Opened,
    private readonly visit: ModelVisit,
    private readonly conversation: Conversation,
    private readonly token: string,
  ) {}

  static async open(backend: FloorBackend, visit: ModelVisit, conversation: Conversation): Promise<EndingReplay> {
    const opened = await openVisit(await backend.empty(NOW), conversation);
    const { floor, visitId } = opened;
    const brief = await floor.briefs.briefFor(visitId, "http://floor.test");
    const given = await call(opened.floor, { method: "GET", url: `/station-runs/${brief!.visit.id}/brief` });

    return new EndingReplay(opened, visit, conversation, (given.result as { token: string }).token);
  }

  async savesConversation(): Promise<void> {
    await call(this.opened.floor, { method: "POST", url: `/conversations/${this.opened.visitId}`, headers: { "content-type": "application/gzip" }, payload: gzipSync("the turns so far") }, this.token);
  }

  async resultLineErrs(): Promise<void> {
    await this.podPosts(ERRED_RESULT);
  }

  async agentPhaseEnds(): Promise<void> {
    await this.podPosts({ kind: "lifecycle", phase: "agent", status: "succeeded", exitCode: 0 });
  }

  async phaseFails(): Promise<void> {
    await this.podPosts({ kind: "lifecycle", phase: "clone", status: "failed", exitCode: 1 });
  }

  private async podPosts(event: object): Promise<void> {
    const { floor, visitId } = this.opened;

    await call(floor, { method: "POST", url: `/station-runs/${visitId}/sink`, payload: { source: { agent: "drafter", pod: "agent-job-drafter" }, event } });
    await floor.loop.pass();
  }

  async read() {
    const { floor, runId, visitId } = this.opened;
    const [run, visits, records] = await Promise.all([floor.runs.get(runId), floor.runs.visits(runId), this.recordsOf(visitId)]);
    const named = () => this.visit;
    const report = visits[0]!.report;
    const stations = this.conversation === "continue" ? await this.continuingStations() : {};

    return {
      run: [["one", run!.lineId, run!.outcome === null ? "open" : { settled: modelOutcome(run!.outcome) }]],
      ...stopFacts("one", run!),
      visit: [[this.visit, report ? stateOf(report.outcome) : "open"]],
      recordOf: records.map((record) => [this.visit, RECORD_TYPES[record.kind as keyof typeof RECORD_TYPES]]),
      ...(await walkEventFacts(floor.events, visits, "one", named)),
      ...stations,
    };
  }

  /** The station's setting, and the conversation the brief of the visit names. */
  private async continuingStations() {
    const { floor, visitId } = this.opened;
    const [station, brief] = await Promise.all([floor.definitions.latest<{ conversation?: string }>("station", "replayed"), floor.briefs.briefFor(visitId, "http://floor.test")]);

    return {
      conversationContinues: station!.body.conversation === "continue" ? ["replayed"] : [],
      conversationOf: [[this.visit, brief!.conversation.mode]],
    };
  }

  /** Every end is logged, and no rule of the model adds a record for one. */
  private async recordsOf(visitId: string): Promise<StationRunRecord[]> {
    const kinds = Object.keys(RECORD_TYPES) as (keyof typeof RECORD_TYPES)[];
    const pages = await Promise.all(kinds.map((kind) => this.opened.floor.records.list(visitId, kind, PAGE)));

    return pages.flatMap((page) => page.items).filter((record) => (record.body as { kind?: string } | null)?.kind !== "lifecycle");
  }
}

const stateOf = (outcome: string) => (outcome === "success" ? "succeeded" : outcome);

async function openVisit(floor: ReplayedFloor, conversation: Conversation): Promise<Opened> {
  const { definitions, runs } = floor;

  await definitions.put("agent_definition", "drafter", { settings: { model: "claude-sonnet-5-6", prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 } });
  await definitions.put("station", "replayed", { kind: "agent", agentDefinition: "drafter", outcomes: ["success", "failed"], needs: [], produces: [], ...(conversation === "continue" ? { conversation } : {}) });
  await definitions.put("line", "replayed", { entry: "replayed", exit: "done", args: {}, nodes: [{ id: "replayed", station: "replayed" }, { id: "done" }], edges: [{ from: "replayed", to: "done", on: "success" }] });
  const { run } = await runs.start({ lineId: "replayed", repo: "r", startItems: {} });
  const { visit } = await runs.openVisit(run.id, "replayed", 1);
  const [dispatch] = await floor.events.claim({ names: ["station_run.dispatch"], tags: ["kind:agent"], limit: 1, claimedBy: "east" });

  await floor.events.ack(dispatch!.id, "east");

  return { floor, runId: run.id, visitId: visit.id };
}
