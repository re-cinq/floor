// One replay of the start "branches": the first station produced the draft, and both branches of the fan-out are open on it. The model's branches 1 and 2 are the branches 0 and 1 of the store.
import type { StoreHarnessWith } from "../../packages/store/src/store-harness.fixtures.js";
import type { LineBody, StationBody, Visit } from "../../packages/store/src/types.js";

export type BriefHarness = StoreHarnessWith<"runs" | "definitions" | "briefs" | "blobs">;

export type ModelVisit = { stationRun: [string, string, number] } | { branchRun: [string, string, number, number] };

const BASE_URL = "http://floor.test";

const FIRST: StationBody = { kind: "service", outcomes: ["success"], needs: [], produces: [{ name: "items", kind: "value" }, { name: "draft", kind: "file" }] };

const EDITOR: StationBody = { kind: "service", outcomes: ["success"], needs: [{ name: "draft", kind: "file" }], produces: [{ name: "draft", kind: "file" }] };

const LINE: LineBody = {
  entry: "make",
  exit: "done",
  args: {},
  nodes: [{ id: "make", station: "first", fanout: { over: "items", to: "edit" } }, { id: "edit", station: "editor" }, { id: "done" }],
  edges: [
    { from: "make", to: "edit", on: "success" },
    { from: "edit", to: "done", on: "success" },
  ],
};

const modelCallOf = ({ nodeId, iteration, branch }: Visit): ModelVisit =>
  nodeId === "make" ? { stationRun: ["one", "first", iteration] } : { branchRun: ["one", "editor", iteration, branch! + 1] };

export class BriefReplay {
  /** By visit id, the source of the draft in the last brief the visit was answered with. */
  private readonly gave = new Map<string, ModelVisit | "unknown">();
  /** By draft url, the visit that produced that draft. */
  private readonly sources = new Map<string, ModelVisit>();

  private constructor(
    private readonly harness: BriefHarness,
    private readonly runId: string,
  ) {}

  static async open(harness: BriefHarness): Promise<BriefReplay> {
    await harness.reset();
    const definitions = harness.definitions();

    await Promise.all([definitions.put("station", "first", FIRST), definitions.put("station", "editor", EDITOR)]);
    await definitions.put("line", "editing", LINE);
    const { run } = await harness.runs().start({ lineId: "editing", repo: "github.com/re-cinq/floor", startItems: {} });
    const replay = new BriefReplay(harness, run.id);
    const { visit: made } = await harness.runs().openVisit(run.id, "make", 1);

    await replay.reportDraft(made, { items: JSON.stringify(["first", "second"]) });
    await harness.runs().openVisit(run.id, "edit", 1, 0);
    await harness.runs().openVisit(run.id, "edit", 1, 1);

    return replay;
  }

  async reportNewerDraft(): Promise<void> {
    const [first] = await this.branches();

    if (first!.report) return;
    await this.reportDraft(first!, {});
  }

  /** briefFor also answers a visit that has reported; the model asks only for an open one. Asked again, the newer answer replaces the older. */
  async askBrief(call: ModelVisit): Promise<void> {
    const visits = await this.harness.runs().visits(this.runId);
    const visit = visits.find((candidate) => JSON.stringify(modelCallOf(candidate)) === JSON.stringify(call))!;

    if (visit.report) return;
    const brief = await this.harness.briefs().briefFor(visit.id, BASE_URL);
    const draft = brief!.needs.find((need) => need.name === "draft");
    const source = draft?.kind === "file" ? this.sources.get(draft.url) : undefined;

    this.gave.set(visit.id, source ?? "unknown");
  }

  async facts() {
    const visits = await this.harness.runs().visits(this.runId);
    const branches = visits.filter(({ nodeId }) => nodeId === "edit");

    return {
      visit: visits.map((visit) => [modelCallOf(visit), visit.report ? "succeeded" : "open"]),
      producedItem: visits.filter(({ report }) => report?.produced?.draft).map((visit) => [modelCallOf(visit), "draft"]),
      needGiven: branches.map((visit) => [modelCallOf(visit), "draft", this.givenAtOpening(visit)]),
      briefGave: branches.filter(({ id }) => this.gave.has(id)).map((visit) => [modelCallOf(visit), "draft", this.gave.get(visit.id)]),
    };
  }

  /** The frozen text of a file need is the path of its blob, which every floor has recorded. */
  private givenAtOpening({ brief }: Visit): ModelVisit | undefined {
    const { needs } = brief;

    return this.sources.get(`${BASE_URL}${needs.draft}`);
  }

  private async branches(): Promise<Visit[]> {
    const visits = await this.harness.runs().visits(this.runId);

    return visits.filter(({ nodeId }) => nodeId === "edit").sort((left, right) => left.branch! - right.branch!);
  }

  private async reportDraft(visit: Visit, produced: Record<string, string>): Promise<void> {
    const call = modelCallOf(visit);
    const { hash } = await this.harness.blobs().put(Buffer.from(`draft of ${JSON.stringify(call)}`));

    this.sources.set(`${BASE_URL}/blobs/${hash}`, call);
    await this.harness.runs().report(visit.id, { outcome: "success", produced: { ...produced, draft: hash } });
  }
}
