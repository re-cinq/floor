// One agent visit of a cancelled run, and the journal of the run as the journal route's own reader answers it.
import { gzipSync } from "node:zlib";
import type { JournalEntry, Run, Visit } from "@floor/store";
import { LateReport, modelOutcome, producedItems, walkEventFacts } from "../agent-pods/walk-facts.js";
import { stopFacts } from "../dispatch/stop-facts.js";
import { call, type ReplayedFloor } from "../floor.js";
import { entryTerm } from "../live/following-replay.js";
import { mintVisitToken } from "../../apps/api/src/visit-token.js";
import type { JournalBackend } from "./journal-floor.js";

export type ModelVisit = { stationRun: [string, string, number] };

const FAR_EXPIRY = new Date("2100-01-01T00:00:00Z");
const CREATED = 201;
const EVERY_ENTRY = 100;
const EVERY_RECORD = 10;
const EVERY_EVENT = 50;
const RECORD_KINDS = ["log", "turn", "llm_call", "produced", "session", "fallback"] as const;
const STANDINGS: Record<string, string> = { success: "succeeded", failed: "failed" };

const named = ({ nodeId, iteration }: Visit): ModelVisit => ({ stationRun: ["one", nodeId, iteration] });
const termOf = (kind: string) => (kind === "llm_call" ? "llmCall" : kind);
const runState = (run: Run) => (run.outcome ? { settled: modelOutcome(run.outcome) } : "open");

export class JournalReplay {
  private runId = "";
  private sessionLeft: ModelVisit[] = [];
  private beforeTheJournal: string[] = [];
  private readonly late: LateReport<ModelVisit>;

  private constructor(
    private readonly floor: ReplayedFloor,
    settledReportLeft: string[],
  ) {
    this.late = new LateReport(settledReportLeft);
  }

  static async open(backend: JournalBackend, settledReportLeft: string[], journalSessionLeft: ModelVisit[]): Promise<JournalReplay> {
    const replay = new JournalReplay(await backend.empty(), settledReportLeft);

    await replay.begin();
    replay.sessionLeft = journalSessionLeft;

    return replay;
  }

  /** The visit of the old run ended after its run was cancelled, and then its journal is taken away. */
  static async beforeJournal(backend: JournalBackend, runName: string): Promise<JournalReplay> {
    const replay = await JournalReplay.open(backend, [runName], []);

    await replay.report("success");
    await backend.forgetJournal(replay.runId);
    replay.beforeTheJournal = [runName];

    return replay;
  }

  async saveSession({ stationRun: [, nodeId] }: ModelVisit): Promise<void> {
    const visit = (await this.visits()).find((each) => each.nodeId === nodeId)!;

    // The bookkeeping holds one save; whether the floor takes it on a visit that is over is its own answer.
    if (this.sessionLeft.length === 0) return;
    const token = mintVisitToken(visit.id, FAR_EXPIRY, this.floor.config.visitTokenSecret);
    const { statusCode } = await call(this.floor, { method: "POST", url: `/conversations/${visit.id}`, payload: gzipSync("a conversation") }, token);

    if (statusCode === CREATED) this.sessionLeft = [];
  }

  async report(outcome: "success" | "failed"): Promise<void> {
    const run = await this.run();
    const visit = (await this.visits()).find((each) => each.report === null);

    if (!visit) return;
    await this.floor.runs.report(visit.id, { outcome, produced: outcome === "success" ? { draft: "text" } : {} });
    await this.floor.loop.pass();
    this.late.note(run, named(visit));
  }

  async read() {
    const [run, visits, page] = await Promise.all([this.run(), this.visits(), this.floor.journal.since(this.runId, 0, EVERY_ENTRY)]);
    const entries: JournalEntry[] = page!.items;
    const { visitDispatch, visitAbort, runEvent } = await walkEventFacts(this.floor.events, visits, "one", named);
    const records = await Promise.all(visits.map((visit) => this.recordsOf(visit)));

    return {
      run: [["one", "sample", runState(run)]],
      visitDispatch,
      visitAbort,
      runEvent,
      ...stopFacts("one", run),
      visit: visits.map((visit) => [named(visit), visit.report ? STANDINGS[visit.report.outcome]! : "open"]),
      producedItem: producedItems(visits, named),
      journalled: entries.map((entry) => ["one", entry.seq, entryTerm(entry)]),
      journalOutcome: entries.flatMap((entry) => (entry.kind === "run_settled" ? [["one", entry.seq, runState(entry.run)]] : [])),
      recordOf: records.flat(),
      costMissing: await this.missing(visits),
      runBeforeJournal: this.beforeTheJournal,
      journalSessionLeft: this.sessionLeft,
      ...this.late.facts(),
    };
  }

  private async recordsOf(visit: Visit) {
    const pages = await Promise.all(RECORD_KINDS.map(async (kind) => ({ kind, page: await this.floor.records.list(visit.id, kind, { limit: EVERY_RECORD }) })));

    return pages.flatMap(({ kind, page }) => page.items.map(() => [named(visit), termOf(kind)]));
  }

  private async missing(visits: Visit[]) {
    const page = await this.floor.events.feed({ name: "internal.cost.missing", limit: EVERY_EVENT });

    return page.items.map(({ payload }) => {
      const visit = visits.find(({ id }) => id === (payload as { visitId: string }).visitId)!;

      return [named(visit), STANDINGS[visit.report!.outcome]];
    });
  }

  private async begin(): Promise<void> {
    const { definitions, runs, loop } = this.floor;

    await definitions.put("agent_definition", "drafter", { settings: { prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 } });
    await definitions.put("station", "first", { kind: "agent", agentDefinition: "drafter", outcomes: ["success", "failed"], needs: [], produces: [{ name: "draft", kind: "value" }] });
    await definitions.put("line", "sample", { entry: "first", exit: "done", args: {}, nodes: [{ id: "first", station: "first" }, { id: "done" }], edges: [{ from: "first", to: "done", on: "success" }] });
    const { run } = await runs.start({ lineId: "sample", repo: "github.com/re-cinq/floor", startItems: {} });

    this.runId = run.id;
    await loop.pass();
    await call(this.floor, { method: "POST", url: `/assembly-runs/${this.runId}/cancel`, payload: { reason: "a person gave it up" } });
  }

  private async run(): Promise<Run> {
    return (await this.floor.runs.get(this.runId))!;
  }

  private visits(): Promise<Visit[]> {
    return this.floor.runs.visits(this.runId);
  }
}
