// One open visit of a one-node line under the floor's routes and loop, and what the store holds of the run said as the facts of the model.
import type { LineBody, StationBody } from "@floor/store";
import { buildLoop, type FloorLoop } from "../apps/api/src/engine/loop.js";
import { serviceHeaders, type FloorBackend, type ReplayedFloor } from "./blobs/floor.js";

const NOW = new Date("2026-01-01T00:00:00Z");
const FAR_MS = 86_400_000;

export type ModelVisit = Record<string, unknown>;

const STANDINGS: Record<string, string> = { success: "succeeded", failed: "failed", cancelled: "cancelled", changes_requested: "changesRequested" };

/** The line and the station are called in the store as the model calls them; success leads to the exit and anything else to the fail node. */
export interface WalkedLine {
  line: string;
  station: string;
  stationBody: StationBody;
}

export class WalkedRun {
  private static loop: FloorLoop | undefined;

  private constructor(
    readonly floor: ReplayedFloor,
    readonly visitId: string,
    private readonly runId: string,
    private readonly names: WalkedLine,
  ) {}

  static async open(backend: FloorBackend, names: WalkedLine): Promise<WalkedRun> {
    await WalkedRun.stopLoop();
    const floor = await backend.empty(() => NOW, FAR_MS);
    const { definitions, runs } = floor.deps;

    await Promise.all([definitions.put("station", names.station, names.stationBody), definitions.put("line", names.line, lineOf(names.station)), definitions.put("agent_definition", "drafter", AGENT)]);
    const { run } = await runs.start({ lineId: names.line, repo: "r", startItems: {} });
    const { visit } = await runs.openVisit(run.id, names.station, 1);

    WalkedRun.loop = buildLoop(floor.deps, "the-replay");

    return new WalkedRun(floor, visit.id, run.id, names);
  }

  static async stopLoop(): Promise<void> {
    await WalkedRun.loop?.stop();
    WalkedRun.loop = undefined;
  }

  async walk(): Promise<void> {
    await WalkedRun.loop!.pass();
  }

  async cancel(): Promise<void> {
    await this.floor.server.inject({ method: "POST", url: `/assembly-runs/${this.runId}/cancel`, headers: serviceHeaders(), payload: { reason: "a person gave it up" } });
    await this.walk();
  }

  /** The events of that name about the visit, as GET /events answers them. */
  async eventsNamed(name: string): Promise<{ ackedAt: string | null; lastError: string | null }[]> {
    const { result } = await this.floor.server.inject({ method: "GET", url: `/events?name=${name}&station-run=${this.visitId}`, headers: serviceHeaders() });

    return (result as unknown as { items: { ackedAt: string | null; lastError: string | null }[] }).items;
  }

  async facts(visit: ModelVisit) {
    const [run, stored] = await Promise.all([this.floor.deps.runs.get(this.runId), this.floor.deps.runs.visit(this.visitId)]);
    const outcome = stored?.report?.outcome;

    return {
      run: [["one", this.names.line, run!.outcome === null ? "open" : { settled: run!.outcome }]],
      visit: [[visit, outcome === undefined ? "open" : (STANDINGS[outcome] ?? "unlisted")]],
    };
  }
}

const AGENT = { settings: { model: "claude-sonnet-5-6", prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 } };

function lineOf(station: string): LineBody {
  return {
    entry: station,
    exit: "done",
    fail: "broken",
    args: {},
    nodes: [{ id: station, station }, { id: "done" }, { id: "broken" }],
    edges: [{ from: station, to: "done", on: "success" }, { from: station, to: "broken", on: "always" }],
  };
}
