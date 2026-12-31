// One replay of the starts on a git subject: each start goes through the route or through a declared event, on a floor of its own.
import type { LineBody } from "../../packages/store/src/types.js";
import { serviceHeaders, type FloorBackend, type ReplayedFloor } from "../blobs/floor.js";
import { Dispatcher } from "../../apps/api/src/engine/dispatcher.js";
import { LINE_ID, factsOf, runsOf } from "./subjects-facts.js";

const OPENED = "github.pull_request.opened";

const LINE: LineBody = {
  entry: "first",
  exit: "done",
  start: { on: [OPENED], args: { target: "{repository}@{head_ref}" } },
  args: { target: { kind: "git", subject: true } },
  nodes: [{ id: "first", station: "first" }, { id: "done" }],
  edges: [{ from: "first", to: "done", on: "success" }],
};

export interface Caller {
  door: "route" | "event";
  repo: string;
}

export interface Callers {
  first: Caller;
  other: Caller;
}

export interface Given {
  run: unknown[];
  idleRun: string[];
  startArrived: string[];
  respelledStart: string[];
}

export class SubjectsReplay {
  private readonly names = new Map<string, string>();
  private startArrived: string[];
  private respelledStart: string[];
  private floor!: ReplayedFloor;

  private constructor(private readonly callers: Callers, private readonly given: Given) {
    this.startArrived = given.startArrived;
    this.respelledStart = given.respelledStart;
  }

  static async open(backend: FloorBackend, callers: Callers, given: Given): Promise<SubjectsReplay> {
    const replay = new SubjectsReplay(callers, given);

    replay.floor = await backend.empty(() => new Date("2026-01-01T00:00:00Z"), 0);
    await replay.define();
    if (given.run.length > 0) await replay.begin();

    return replay;
  }

  async startOnSubject(key: string): Promise<void> {
    this.startArrived = this.startArrived.filter((waiting) => waiting !== key);
    await this.begin();
  }

  async startRespelled(key: string): Promise<void> {
    this.respelledStart = this.respelledStart.filter((waiting) => waiting !== key);
    await this.startBy(this.callers.other);
  }

  /** The check file drops the starts still to make once the run is cancelled. */
  async cancel(): Promise<void> {
    const [runId] = this.names.keys();

    if (!runId) return;
    await this.post(`/assembly-runs/${runId}/cancel`, { reason: "by hand" });
    [this.startArrived, this.respelledStart] = [[], []];
  }

  async read() {
    const facts = await factsOf(this.floor, this.names, this.given.idleRun);

    return { ...facts, startArrived: this.startArrived, respelledStart: this.respelledStart };
  }

  private async define(): Promise<void> {
    const { definitions } = this.floor.deps;

    await definitions.put("line", LINE_ID, LINE);
    await definitions.put("station", "first", { kind: "service", outcomes: ["success"], needs: [], produces: [] });
  }

  private async begin(): Promise<void> {
    await this.startBy(this.callers.first);
    const runs = await runsOf(this.floor);
    const begun = runs.filter((run) => !this.names.has(run.id));

    begun.forEach((run) => this.names.set(run.id, this.names.size === 0 ? "one" : "unexpected"));
  }

  private async startBy({ door, repo }: Caller): Promise<void> {
    await (door === "route" ? this.startThroughRoute(repo) : this.startThroughEvent(repo));
  }

  private async startThroughRoute(repo: string): Promise<void> {
    await this.post(`/assembly-lines/${LINE_ID}/start`, { repo, startItems: { target: { kind: "git", ref: `${repo}@main`, by: "start" } } });
  }

  private async startThroughEvent(repo: string): Promise<void> {
    const { runs, events, outside, schedules, clusters } = this.floor.deps;
    const dispatcher = new Dispatcher({ runs, events, outside, schedules, clusters, claimedBy: "the-replay" });

    await this.post("/events", { name: OPENED, payload: { repository: repo, head_ref: "main" } });
    while ((await dispatcher.tick()) > 0);
  }

  private async post(url: string, payload: object): Promise<void> {
    await this.floor.server.inject({ method: "POST", url, headers: serviceHeaders(), payload });
  }
}
