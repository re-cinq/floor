// The floor of the definitions replays: the sample line, its stations and agent definitions, a run walked by reports, and the deletes and puts that come between, said as the facts of the models.
import type { LineBody, Run, StationBody, Visit } from "@floor/store";
import { LateReport, modelOutcome, producedItems } from "../agent-pods/walk-facts.js";
import { refusedFacts } from "../dispatch/stop-facts.js";
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";

export type Named = "writer" | "spare";
export type StationName = "first" | "second";
export type ModelVisit = { stationRun: [string, string, number] };

export interface Given {
  /** The run that is there from the start, and whether a start by the route is still to begin it. */
  walking: boolean;
  startArrived: string[];
  idleRun: string[];
  stations: StationName[];
  /** Of those, the ones that still have their one version. */
  unpublished: StationName[];
  definitions: Named[];
  shopRun: boolean;
  variantInDefinition: boolean;
  unnamedAgent: boolean;
  archivedStations: StationName[];
  settledReportLeft: string[];
  stationDeleteAsked: StationName[];
  definitionDeleteAsked: Named[];
  definitionRestoreAsked: Named[];
  descriptionPutAsked: StationName[];
  definitionPutAsked: [Named, string][];
  variantPutAsked: [Named, string][];
}

const NOW = new Date("2026-01-01T00:00:00Z");
const CONFLICT = 409;
const REPO = "github.com/re-cinq/floor";
const SHOP = "github.com/re-cinq/shop";

const REWORDED = "Writes the draft again.";

const BASE = { model: "claude-sonnet-5-6", prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 };
const VARIANT = { model: "claude-haiku-5-5" };
const WITHOUT_VARIANTS = { settings: { ...BASE, timeoutMinutes: 25 } };

const PRODUCED = { draft: "text", notes: "text" };

const value = (name: string) => ({ name, kind: "value" as const });

const FIRST: StationBody = { kind: "agent", agentDefinition: "writer", outcomes: ["success", "failed"], needs: [], produces: [value("draft"), value("notes")] };
const SECOND: StationBody = { kind: "service", outcomes: ["success", "failed"], needs: [value("draft"), value("notes")], produces: [] };

const lineOf = (second: string): LineBody => ({
  entry: "first",
  exit: "done",
  fail: "abandoned",
  args: { ticket: { kind: "value", subject: true } },
  nodes: [{ id: "first", station: "first" }, { id: "second", station: second }, { id: "done" }, { id: "abandoned" }],
  edges: [
    { from: "first", to: "second", on: "success" },
    { from: "first", to: "first", on: "failed", iterationMax: 1 },
    { from: "second", to: "done", on: "success" },
    { from: "second", to: "abandoned", on: "always" },
  ],
});

const STANDINGS: Record<string, string> = { success: "succeeded", failed: "failed" };

const reasonFacts = (reason: string | null) => ({
  noStationReason: reason === 'no station "first"' ? [["one", "first"]] : [],
  noDefinitionReason: reason === 'no agent definition "writer"' ? [["one", "writer"]] : [],
  noAgentNamedReason: reason === "agent station has no agent_definition" ? [["one", "first"]] : [],
});

export class WalkReplay {
  private runId = "";
  private readonly refused: Named[] = [];
  private readonly late: LateReport<ModelVisit>;
  private readonly putBack: StationName[] = [];
  private readonly stored: [StationName, number][] = [];

  private constructor(
    private readonly floor: ReplayedFloor,
    private given: Given,
  ) {
    this.late = new LateReport(given.settledReportLeft);
  }

  static async open(backend: FloorBackend, given: Given): Promise<WalkReplay> {
    const replay = new WalkReplay(await backend.empty(() => NOW), given);

    await replay.define();
    if (given.walking) await replay.begin();
    await replay.publishSecondVersions();
    await replay.archiveGiven();

    return replay;
  }

  /** The one start that arrived begins its run. */
  async begin(): Promise<void> {
    if (this.runId) return;
    const startItems = { ticket: { kind: "value" as const, ref: "one", by: "start" } };
    const { run } = await this.floor.runs.start({ lineId: "sample", repo: this.given.shopRun ? SHOP : REPO, startItems });

    this.runId = run.id;
    this.given = { ...this.given, startArrived: [] };
    await this.floor.loop.pass();
  }

  async report(outcome: "success" | "failed", produced?: Record<string, string>): Promise<void> {
    const run = await this.run();
    const visit = (await this.visits()).find((each) => each.report === null);

    if (!visit) return;
    const made = outcome === "success" && visit.nodeId === "first" ? PRODUCED : {};

    await this.floor.runs.report(visit.id, { outcome, produced: produced ?? made });
    await this.floor.loop.pass();
    this.late.note(run!, this.named(visit));
  }

  async cancel(): Promise<void> {
    await call(this.floor, { method: "POST", url: `/assembly-runs/${this.runId}/cancel`, payload: { reason: "a person gave it up" } });
    await this.floor.loop.pass();
  }

  async deleteStation(station: StationName): Promise<void> {
    await call(this.floor, { method: "DELETE", url: `/stations/${station}` });
    this.given = { ...this.given, stationDeleteAsked: this.given.stationDeleteAsked.filter((asked) => asked !== station) };
  }

  async deleteDefinition(definition: Named): Promise<void> {
    const { statusCode } = await call(this.floor, { method: "DELETE", url: `/agent-definitions/${definition}` });

    if (statusCode === CONFLICT) this.refused.push(definition);
    this.given = { ...this.given, definitionDeleteAsked: this.given.definitionDeleteAsked.filter((asked) => asked !== definition) };
  }

  /** The put of what the definition holds, which brings it back only when it was archived. */
  async restore(definition: Named): Promise<void> {
    const [newest] = await this.floor.definitions.versions("agent_definition", definition);
    const { result } = await call(this.floor, { method: "PUT", url: `/agent-definitions/${definition}`, payload: newest!.body as object });

    if (!(result as { created: boolean }).created) return;
    this.given = { ...this.given, definitionRestoreAsked: this.given.definitionRestoreAsked.filter((asked) => asked !== definition) };
  }

  /** The latest version is put again with new words alone. */
  async reword(station: StationName): Promise<void> {
    if (!this.given.descriptionPutAsked.includes(station)) return;
    const [newest] = await this.floor.definitions.versions<StationBody>("station", station);

    await this.putStation(station, { ...newest!.body, description: REWORDED });
    this.given = { ...this.given, descriptionPutAsked: this.given.descriptionPutAsked.filter((asked) => asked !== station) };
    await this.noteReworded(station);
  }

  /** A second version of a station that has one. */
  async publish(station: StationName): Promise<void> {
    const versions = await this.floor.definitions.versions<StationBody>("station", station);

    if (versions.length === 1) await this.putStation(station, { ...versions[0]!.body, outcomes: ["success", "failed", "skipped"] });
  }

  private async putStation(station: StationName, body: StationBody): Promise<void> {
    const wasArchived = !(await this.floor.definitions.latest("station", station));

    await call(this.floor, { method: "PUT", url: `/stations/${station}`, payload: body });
    if (wasArchived && (await this.floor.definitions.latest("station", station))) this.putBack.push(station);
  }

  private async noteReworded(station: StationName): Promise<void> {
    const versions = (await this.floor.definitions.versions<StationBody>("station", station)).reverse();
    const held = versions.findIndex(({ body }) => body.description === REWORDED);

    if (held >= 0) this.stored.push([station, held + 1]);
  }

  async putVariant(definition: Named): Promise<void> {
    await this.put(definition, { settings: BASE, variants: { [SHOP]: VARIANT } });
    this.given = { ...this.given, variantPutAsked: [] };
  }

  async putWithoutVariants(definition: Named): Promise<void> {
    await this.put(definition, WITHOUT_VARIANTS);
    this.given = { ...this.given, definitionPutAsked: [] };
  }

  async read() {
    const [run, visits] = await Promise.all([this.run(), this.visits()]);

    return {
      ...(await this.definitionFacts()),
      ...(await this.stationFacts()),
      ...(await this.visitFacts(visits)),
      ...this.runFacts(run),
      deadlinePassed: visits.filter(({ deadline }) => deadline !== null && deadline < NOW).map((visit) => this.named(visit)),
      ...this.late.facts(),
      startArrived: this.given.startArrived,
      definitionDeleteRefused: this.refused,
      stationDeleteAsked: this.given.stationDeleteAsked,
      definitionDeleteAsked: this.given.definitionDeleteAsked,
      definitionRestoreAsked: this.given.definitionRestoreAsked,
      descriptionPutAsked: this.given.descriptionPutAsked,
      descriptionStored: this.stored,
      stationPutBack: this.putBack,
      definitionPutAsked: this.given.definitionPutAsked,
      variantPutAsked: this.given.variantPutAsked,
    };
  }

  private async define(): Promise<void> {
    const { definitions } = this.floor;
    await Promise.all(this.given.definitions.map((id) => definitions.put("agent_definition", id, this.firstVersion(id))));
    await definitions.put("station", "first", this.firstStation());
    const pinned = await definitions.put("station", "second", SECOND);

    await definitions.put("line", "sample", lineOf(`second@${pinned.hash}`));
  }

  private firstStation(): StationBody {
    return this.given.unnamedAgent ? { ...FIRST, agentDefinition: undefined } : FIRST;
  }

  /** A station the start states has two versions, the second of them published after the visit that is open opened. */
  private async publishSecondVersions(): Promise<void> {
    const bodies: Record<StationName, StationBody> = { first: this.firstStation(), second: SECOND };

    for (const station of this.given.stations.filter((each) => !this.given.unpublished.includes(each))) await this.floor.definitions.put("station", station, { ...bodies[station], outcomes: ["success", "failed", "skipped"] });
  }

  private firstVersion(id: Named) {
    return id === "writer" && this.given.variantInDefinition ? { settings: BASE, variants: { [SHOP]: VARIANT } } : { settings: BASE };
  }

  private async archiveGiven(): Promise<void> {
    for (const station of this.given.archivedStations) await this.floor.definitions.archive("station", station);
  }

  private async put(definition: Named, body: object): Promise<void> {
    await call(this.floor, { method: "PUT", url: `/agent-definitions/${definition}`, payload: body });
  }

  private run(): Promise<Run | null> {
    return this.runId ? this.floor.runs.get(this.runId) : Promise.resolve(null);
  }

  private visits(): Promise<Visit[]> {
    return this.runId ? this.floor.runs.visits(this.runId) : Promise.resolve([]);
  }

  private named({ nodeId, iteration }: Visit): ModelVisit {
    return { stationRun: ["one", nodeId, iteration] };
  }

  private runFacts(run: Run | null) {
    if (!run) return { run: [], runAbout: [], runRepo: [], idleRun: this.given.idleRun, ...refusedFacts("one", { outcome: null, reason: null }), ...reasonFacts(null) };
    const state = run.outcome ? { settled: modelOutcome(run.outcome) } : "open";
    const runRepo = run.repo === SHOP ? [["one", "shop"]] : [];

    return { run: [["one", "sample", state]], runAbout: [["one", "one"]], runRepo, idleRun: [], ...refusedFacts("one", run), ...reasonFacts(run.reason) };
  }

  private async definitionFacts() {
    const known: Named[] = ["writer", "spare"];
    const held = await Promise.all(
      known.map(async (id) => ({ id, versions: await this.floor.definitions.versions<{ variants?: object }>("agent_definition", id), live: await this.floor.definitions.latest<{ variants?: object }>("agent_definition", id) })),
    );
    const stored = held.filter(({ versions }) => versions.length > 0);

    return {
      definitionLatest: stored.map(({ id, versions }) => [id, versions.length]),
      definitionArchived: stored.filter(({ live }) => !live).map(({ id }) => id),
      definitionVariant: stored.filter(({ live }) => live?.body.variants && SHOP in live.body.variants).map(({ id }) => [id, "shop"]),
      definitionMissing: held.filter(({ id, versions }) => id === "writer" && versions.length === 0).map(({ id }) => id),
      agentUnnamed: await this.unnamed(),
    };
  }

  private async unnamed(): Promise<string[]> {
    const first = await this.floor.definitions.latest<StationBody>("station", "first");

    return first && !first.body.agentDefinition ? ["first"] : [];
  }

  private async stationFacts() {
    const stations: StationName[] = ["first", "second"];
    const held = await Promise.all(stations.map(async (id) => ({ id, versions: await this.floor.definitions.versions("station", id), live: await this.floor.definitions.latest("station", id) })));

    return {
      stationLatest: held.filter(({ id }) => this.given.stations.includes(id)).map(({ id, versions }) => [id, versions.length]),
      stationArchived: held.filter(({ versions, live }) => versions.length > 0 && !live).map(({ id }) => id),
    };
  }

  private async visitFacts(visits: Visit[]) {
    const versionOf = async (kind: "station" | "agent_definition", id: string, hash: string) => {
      const versions = await this.floor.definitions.versions(kind, id);

      return versions.length - versions.findIndex((version) => version.hash === hash);
    };

    const held = await Promise.all(
      visits.map(async (visit) => ({
        visit: this.named(visit),
        standing: visit.report ? STANDINGS[visit.report.outcome]! : "open",
        resolved: await versionOf("station", visit.nodeId, visit.stationHash!),
        definition: visit.agentDefinitionHash ? await versionOf("agent_definition", "writer", visit.agentDefinitionHash) : undefined,
        settings: visit.agentSettings,
      })),
    );
    const ofAgent = held.filter(({ definition }) => definition !== undefined);

    return {
      visit: held.map(({ visit, standing }) => [visit, standing]),
      visitResolved: held.map(({ visit, resolved }) => [visit, resolved]),
      visitDefinition: ofAgent.map(({ visit, definition }) => [visit, definition]),
      visitSettings: ofAgent.map(({ visit, settings }) => [visit, settings?.model === VARIANT.model ? { variantFor: "shop" } : "own"]),
      producedItem: producedItems(visits, (visit) => this.named(visit)),
    };
  }
}
