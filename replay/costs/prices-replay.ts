// One agent visit of a cancelled run over HTTP: its calls are posted to its sink, and what each came to is read back from its stored records.
import { llmCall, type LlmCall, type Run, type Visit } from "./prices-records.js";
import { LateReport, modelOutcome, producedItems } from "../agent-pods/walk-facts.js";
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";
import { mintVisitToken } from "../../apps/api/src/visit-token.js";

export type ModelVisit = { stationRun: [string, string, number] };
export type Call = [ModelVisit, string, string];

export interface Given {
  costCallLeft: Call[];
  costPriceStated: string[];
  settledReportLeft: string[];
}

const NOW = new Date("2026-01-01T00:00:00Z");
const FAR_EXPIRY = new Date("2100-01-01T00:00:00Z");
const TAKEN = 204;
const EVERY_RECORD = 10;
const PRICE = { inputPerMillion: 10, outputPerMillion: 10 };
const TOKENS = { inputTokens: 100, outputTokens: 20 };
const STANDINGS: Record<string, string> = { success: "succeeded", failed: "failed" };

const named = ({ nodeId, iteration }: Visit): ModelVisit => ({ stationRun: ["one", nodeId, iteration] });
const modelNamed = (model: string) => `model-${model}`;
const modelOf = (name: string) => name.replace("model-", "");

const agentBody = (priced: string[]) => ({
  settings: { prompt: "Draft it.", image: "img:1", timeoutMinutes: 20, model: modelNamed("given"), prices: Object.fromEntries(priced.map((model) => [modelNamed(model), PRICE])) },
});

const resultOf = (model: string, said: string) => ({ type: "result", result: "done", is_error: false, ...(said === "price" && { total_cost_usd: 1 }), modelUsage: { [modelNamed(model)]: TOKENS } });

const statesPrice = ({ agentSettings }: Visit, model: string) => Boolean(agentSettings?.prices?.[modelNamed(model)]);

export class PricesReplay {
  private runId = "";
  private readonly late: LateReport<ModelVisit>;
  private callLeft: Call[];
  private priceLeft: string[] = [];
  private openAtPrice: [string, string][] = [];

  private constructor(
    private readonly floor: ReplayedFloor,
    given: Given,
  ) {
    this.callLeft = given.costCallLeft;
    this.late = new LateReport(given.settledReportLeft);
  }

  static async open(backend: FloorBackend, given: Given): Promise<PricesReplay> {
    const replay = new PricesReplay(await backend.empty(() => NOW), given);

    await replay.begin(given.costPriceStated);

    return replay;
  }

  /** The visit has ended with its one call unpriced, and its definition may still come to state a price. */
  /** The visit is open and no price is stated yet. */
  static async unpriced(backend: FloorBackend, given: Omit<Given, "costPriceStated">, costPriceLeft: string[]): Promise<PricesReplay> {
    const replay = await PricesReplay.open(backend, { ...given, costPriceStated: [] });

    replay.priceLeft = costPriceLeft;

    return replay;
  }

  static async ended(backend: FloorBackend, costPriceLeft: string[]): Promise<PricesReplay> {
    const replay = await PricesReplay.open(backend, { costCallLeft: [[{ stationRun: ["one", "first", 1] }, "given", "tokens"]], costPriceStated: [], settledReportLeft: ["one"] });

    await replay.callModel(...replay.callLeft[0]!);
    await replay.report("success");
    replay.priceLeft = costPriceLeft;

    return replay;
  }

  /** Posted whatever stands of the visit, so that the sink itself answers for a visit that is over. */
  async callModel({ stationRun: [, nodeId] }: ModelVisit, model: string, said: string): Promise<void> {
    const visit = (await this.visits()).find((each) => each.nodeId === nodeId);

    if (!visit || !this.callLeft.some(([, left, word]) => left === model && word === said)) return;
    const token = mintVisitToken(visit.id, FAR_EXPIRY, this.floor.config.visitTokenSecret);
    const payload = { source: { agent: "drafter", pod: "agent-job" }, event: resultOf(model, said) };
    const { statusCode } = await call(this.floor, { method: "POST", url: `/station-runs/${visit.id}/sink`, payload }, token);

    if (statusCode !== TAKEN) return;
    this.callLeft = this.callLeft.filter(([, left]) => left !== model);
  }

  async report(outcome: "success" | "failed"): Promise<void> {
    const run = await this.run();
    const visit = (await this.visits()).find((each) => each.report === null);

    if (!visit) return;
    await this.floor.runs.report(visit.id, { outcome, produced: outcome === "success" ? { draft: "text" } : {} });
    await this.floor.loop.pass();
    this.late.note(run, named(visit));
  }

  async statePrice(model: string): Promise<void> {
    if (!this.priceLeft.includes(model)) return;
    const open = (await this.visits()).filter((visit) => visit.report === null);

    this.openAtPrice.push(...open.map(({ id }): [string, string] => [id, model]));
    await this.floor.definitions.put("agent_definition", "drafter", agentBody([model]));
    await this.floor.loop.pass();
    this.priceLeft = this.priceLeft.filter((left) => left !== model);
  }

  async read() {
    const [run, visits, agent] = await Promise.all([this.run(), this.visits(), this.floor.definitions.latest("agent_definition", "drafter")]);
    const calls = (await Promise.all(visits.map((visit) => this.callsOf(visit)))).flat();
    const priced = Object.keys((agent!.body as { settings: { prices?: object } }).settings.prices ?? {});

    return {
      run: [["one", "sample", run.outcome ? { settled: modelOutcome(run.outcome) } : "open"]],
      visit: visits.map((visit) => [named(visit), visit.report ? STANDINGS[visit.report.outcome]! : "open"]),
      producedItem: producedItems(visits, named),
      recordOf: calls.map(({ visit }) => [named(visit), "llmCall"]),
      costCall: calls.map(({ visit, model, said }) => [named(visit), model, said]),
      costPriced: calls.filter(({ visit }) => visit.report !== null).map(({ visit, model, source }) => [named(visit), model, source]),
      costPriceStated: priced.map(modelOf),
      costPriceCameLater: this.cameLater(visits),
      // Whatever the stored run holds under a name that speaks of money.
      storedRunCost: Object.entries(run).filter(([key]) => /cost|usd/i.test(key)).map(([, held]) => ["one", held]),
      costCallLeft: this.callLeft,
      costPriceLeft: this.priceLeft,
      ...this.late.facts(),
    };
  }

  /** The visits that were open when a price was stated and whose own stored settings state none for the model. */
  private cameLater(visits: Visit[]) {
    return this.openAtPrice.flatMap(([id, model]) => {
      const visit = visits.find((each) => each.id === id)!;

      return statesPrice(visit, model) ? [] : [[named(visit), model]];
    });
  }

  private async callsOf(visit: Visit): Promise<LlmCall[]> {
    const { items: noted } = await this.floor.records.list(visit.id, "llm_call", { limit: EVERY_RECORD });

    return noted.map(({ body }) => llmCall(visit, body));
  }

  private async begin(priced: string[]): Promise<void> {
    const { definitions, runs, loop } = this.floor;

    await definitions.put("agent_definition", "drafter", agentBody(priced));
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
