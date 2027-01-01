// One replay of the starts around an archived line: each start, archiving and put is a call of its route, on a floor of its own.
import { serviceHeaders, type FloorBackend, type ReplayedFloor } from "../blobs/floor.js";
import { Dispatcher } from "../../apps/api/src/engine/dispatcher.js";
import { repoLineId } from "../../packages/store/src/repo-name.js";
import { BODIES, LINE_ID, OPENED, WIDGETS, allVersions, factsOf, listedRuns, nameOf, type BodyName } from "./archived-starts-facts.js";

export type Ask = { startFor: string } | { eventFor: string } | { pinnedFor: [string, { hashOf: BodyName }] };

export type Draft = [string, BodyName];

export interface Given {
  lineStartOffer: Ask[];
  lineBringBackLeft: string[];
  lineDraft: Draft[];
}

const BAD_REQUEST = 400;
const CONFLICT = 409;
const BEGAN = new Date("2026-01-01T00:00:00Z").getTime();

export class ArchivedStartsReplay {
  private now = BEGAN;
  private offers: Ask[];
  private bringBackLeft: string[];
  private turnedAway: Ask[] = [];
  private archiveRefused: unknown[] = [];
  private began: unknown[] = [];
  private floor!: ReplayedFloor;

  private constructor(private readonly given: Given) {
    this.offers = given.lineStartOffer;
    this.bringBackLeft = given.lineBringBackLeft;
  }

  static async open(backend: FloorBackend, given: Given): Promise<ArchivedStartsReplay> {
    const replay = new ArchivedStartsReplay(given);

    replay.floor = await backend.empty(() => new Date(replay.now), 0);
    await replay.define();

    return replay;
  }

  /** A start that is turned away is remembered, and one the run appeared after is noted with its door. */
  async start(ask: Ask): Promise<void> {
    const before = await listedRuns(this.floor);

    if (await this.isTurnedAway(ask)) this.turnedAway = [ask];
    const after = await listedRuns(this.floor);

    if (after.length > before.length) this.began = [...this.began, ["one", "eventFor" in ask ? "event" : "api", ask]];
  }

  async archiveLine(): Promise<void> {
    await this.archive(`/assembly-lines/${LINE_ID}`, "floorWide");
  }

  async archiveOwnVersions(): Promise<void> {
    await this.archive(`/assembly-lines/${LINE_ID}/repos/${encodeURIComponent(WIDGETS)}`, { ownOf: "widgets" });
  }

  async put(body: BodyName): Promise<void> {
    const { definitions } = this.floor.deps;
    const wasArchived = !(await definitions.latest("line", LINE_ID));

    await this.call("PUT", `/assembly-lines/${LINE_ID}`, { id: LINE_ID, ...BODIES[body] });
    if (wasArchived) this.bringBackLeft = [];
  }

  /** The check file drops the offers once the one run is cancelled. */
  async cancel(): Promise<void> {
    const runs = await listedRuns(this.floor);

    if (runs.length === 0) return;
    await this.call("POST", `/assembly-runs/${runs[0]!.id}/cancel`, { reason: "by hand" });
    this.offers = [];
  }

  async read() {
    const facts = await factsOf(this.floor);
    // The check file drops the draft once the line brought back is archived again.
    const draftDropped = this.bringBackLeft.length === 0 && facts.lineArchived.includes("floorWide");

    return {
      ...facts,
      lineStartOffer: this.offers,
      lineDraft: draftDropped ? [] : this.given.lineDraft,
      lineBringBackLeft: this.bringBackLeft,
      lineStartTurnedAway: this.turnedAway,
      startBegan: this.began,
      lineArchiveRefused: this.archiveRefused,
    };
  }

  private async define(): Promise<void> {
    const { definitions } = this.floor.deps;

    await definitions.put("station", "first", { kind: "service", outcomes: ["success"], needs: [], produces: [] });
    await definitions.put("line", LINE_ID, BODIES.first);
    await definitions.put("repo_line", repoLineId(LINE_ID, WIDGETS), BODIES.forWidgets);
  }

  private async isTurnedAway(ask: Ask): Promise<boolean> {
    if ("eventFor" in ask) return this.startThroughEvent();
    if ("startFor" in ask) return this.startThroughRoute();
    const [, pinned] = ask.pinnedFor;

    return this.startThroughRoute(await this.hashNamed(pinned.hashOf));
  }

  private async startThroughRoute(lineHash?: string): Promise<boolean> {
    const payload = { repo: WIDGETS, lineHash, startItems: { ticket: { kind: "value", ref: "one", by: "start" } } };

    return (await this.call("POST", `/assembly-lines/${LINE_ID}/start`, payload)) === BAD_REQUEST;
  }

  /** An event answers nobody, so it was turned away when no run is there after it. */
  private async startThroughEvent(): Promise<boolean> {
    const { runs, events, outside, schedules, clusters } = this.floor.deps;
    const dispatcher = new Dispatcher({ runs, events, outside, schedules, clusters, claimedBy: "the-replay" });

    await this.call("POST", "/events", { name: OPENED, payload: { repository: WIDGETS, ticket: "one" } });
    while ((await dispatcher.tick()) > 0);
    const begun = await listedRuns(this.floor);

    return begun.length === 0;
  }

  private async hashNamed(body: BodyName): Promise<string> {
    const versions = await allVersions(this.floor);

    return versions.find((version) => nameOf(version.body) === body)!.hash;
  }

  private async archive(url: string, scope: unknown): Promise<void> {
    if ((await this.call("DELETE", url)) !== CONFLICT) return;

    this.archiveRefused = [...this.archiveRefused.filter((refused) => JSON.stringify(refused) !== JSON.stringify(scope)), scope];
  }

  // Each call is a millisecond after the one before, so two archivings are told apart by their dates.
  private async call(method: string, url: string, payload?: object): Promise<number> {
    this.now += 1;
    const response = await this.floor.server.inject({ method, url, headers: serviceHeaders(), payload });

    return response.statusCode;
  }
}
