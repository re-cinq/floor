// One replay of the conversations: the visits of the start, made through the store, and what the brief of the open one names.
import type { StoreHarnessWith } from "../../packages/store/src/store-harness.fixtures.js";
import type { Item, LineBody, Report, StationBody } from "../../packages/store/src/types.js";

export type Stores = StoreHarnessWith<"runs" | "definitions" | "briefs">;

export interface ModelVisit {
  stationRun: [run: string, station: string, round: number];
}

export interface Given {
  visit: [ModelVisit, string][];
  recordOf: [ModelVisit, string][];
  conversationContinues: string[];
  conversationKeyed: string[];
  runRepo: [string, string][];
  conversationKeyValue: [string, number][];
}

type Source = "new" | { restoredFrom: ModelVisit };

const LINE: LineBody = {
  entry: "first",
  exit: "done",
  args: {},
  nodes: [{ id: "first", station: "first" }, { id: "other", station: "other" }, { id: "done" }],
  edges: [
    { from: "first", to: "other", on: "success" },
    { from: "other", to: "done", on: "success" },
  ],
};

const STATION: StationBody = { kind: "agent", agentDefinition: "reviewer", outcomes: ["success", "failed"], needs: [], produces: [] };

const AGENT = { settings: { prompt: "Review it.", image: "img:1", timeoutMinutes: 20 } };

const STATIONS = ["first", "other"];

const KEY = "ticket";

const REPORTS: Record<string, Report> = { succeeded: { outcome: "success" }, failed: { outcome: "failed", error: "boom" } };

async function define(stores: Stores, given: Given): Promise<void> {
  const definitions = stores.definitions();
  const stationBody = (station: string): StationBody => ({
    ...STATION,
    ...(given.conversationContinues.includes(station) ? { conversation: "continue" as const } : {}),
    ...(given.conversationKeyed.includes(station) ? { conversationKey: KEY } : {}),
  });

  await definitions.put("agent_definition", "reviewer", AGENT);
  await Promise.all(STATIONS.map((station) => definitions.put("station", station, stationBody(station))));
  await definitions.put("line", "sample", LINE);
}

async function startRun(stores: Stores, given: Given, run: string): Promise<string> {
  const repo = new Map(given.runRepo).get(run);
  const value = new Map(given.conversationKeyValue).get(run);
  const startItems: Record<string, Item> = value === undefined ? {} : { [KEY]: { kind: "value", ref: String(value), by: "start" } };
  const started = await stores.runs().start({ lineId: "sample", repo: repo ?? null, startItems });

  return started.run.id;
}

/** The order the visits are opened in: the first run before the second, the first node before the other, and the visit that asks last. */
function openingOrder(visits: Given["visit"]): Given["visit"] {
  const placed = ([{ stationRun }, state]: Given["visit"][number]) => {
    const [run, station, round] = stationRun;

    return `${Number(state === "open")} ${run} ${station} ${round}`;
  };

  return [...visits].sort((left, right) => placed(left).localeCompare(placed(right)));
}

export class ConversationsReplay {
  private readonly runIds = new Map<string, string>();
  private readonly visits = new Map<string, ModelVisit>();
  private readonly named = new Map<string, Source>();

  private constructor(
    private readonly stores: Stores,
    private readonly given: Given,
  ) {}

  static async open(stores: Stores, given: Given): Promise<ConversationsReplay> {
    const replay = new ConversationsReplay(stores, given);

    await define(stores, given);

    for (const [visit, state] of openingOrder(given.visit)) {
      await replay.make(visit, state);
    }

    return replay;
  }

  /** What the brief of the visit names, said of the visit. The route refuses the brief of a visit that is done, so nothing is said of one. */
  async ask(visit: ModelVisit): Promise<void> {
    const visitId = this.idOf(visit);
    const brief = await this.stores.briefs().briefFor(visitId, "http://floor.test");
    const { conversation, visit: asked } = brief!;

    if (asked.report) return;
    this.named.set(visitId, conversation.mode === "new" ? "new" : { restoredFrom: this.visits.get(conversation.visitId)! });
  }

  async read() {
    const stored = await Promise.all([...this.visits].map(async ([id, visit]) => ({ visit, record: (await this.stores.runs().visit(id))! })));
    const runs = await this.runFacts();

    return {
      visit: stored.map(({ visit, record }) => [visit, stateOf(record.report)]),
      recordOf: stored.filter(({ record }) => record.report?.sessionRef).map(({ visit }) => [visit, "session"]),
      conversationOf: [...this.named].map(([id, source]) => [this.visits.get(id)!, source]),
      ...(await this.stationFacts()),
      ...runs,
    };
  }

  private async make(visit: ModelVisit, state: string): Promise<void> {
    const [run, station, round] = visit.stationRun;
    const runId = this.runIds.get(run) ?? (await startRun(this.stores, this.given, run));

    this.runIds.set(run, runId);
    const opened = await this.stores.runs().openVisitByHand(runId, station, "ana");

    if (opened.visit.iteration !== round) throw new Error(`the store opened round ${opened.visit.iteration} of ${station}, not ${round}`);
    this.visits.set(opened.visit.id, visit);
    await this.close(runId, opened.visit.id, { visit, state });
  }

  /** A visit that kept a conversation reports the archive it saved; the store closes a cancelled one, with no report of the worker's. */
  private async close(runId: string, visitId: string, { visit, state }: { visit: ModelVisit; state: string }): Promise<void> {
    if (state === "open") return;

    if (state === "cancelled") {
      await this.stores.runs().cancel(runId, "not needed");

      return;
    }

    const saved = this.given.recordOf.some(([kept]) => sameVisit(kept, visit));

    await this.stores.runs().report(visitId, { ...REPORTS[state]!, ...(saved ? { sessionRef: `sha256-${visitId}` } : {}) });
  }

  private idOf(visit: ModelVisit): string {
    return [...this.visits].find(([, known]) => sameVisit(known, visit))![0];
  }

  private async stationFacts() {
    const definitions = this.stores.definitions();
    const stations = await Promise.all(STATIONS.map(async (station) => ({ station, body: (await definitions.latest<StationBody>("station", station))!.body })));

    return {
      conversationContinues: stations.filter(({ body }) => body.conversation === "continue").map(({ station }) => station),
      conversationKeyed: stations.filter(({ body }) => body.conversationKey === KEY).map(({ station }) => station),
    };
  }

  private async runFacts() {
    const runs = await Promise.all(
      [...this.runIds].map(async ([name, id]) => {
        const run = (await this.stores.runs().get(id))!;

        const bag = new Map(Object.entries(await this.stores.runs().bagOf(run)));

        return { name, repo: run.repo, value: bag.get(KEY)?.ref };
      }),
    );

    return {
      runRepo: runs.flatMap(({ name, repo }) => (repo === null ? [] : [[name, repo]])),
      conversationKeyValue: runs.flatMap(({ name, value }) => (value === undefined ? [] : [[name, Number(value)]])),
    };
  }
}

const sameVisit = (left: ModelVisit, right: ModelVisit) => left.stationRun.join() === right.stationRun.join();

function stateOf(report: Report | null): string {
  if (report === null) return "open";
  if (report.outcome === "success") return "succeeded";

  return report.outcome;
}
