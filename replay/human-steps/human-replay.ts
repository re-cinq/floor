// One replay of a run that waits for a person: every step is an event posted at the floor, as a person's page, an outside system or a station posts it.
import type { Report, Visit } from "../../packages/store/src/types.js";
import type { ReplayedFloor } from "../floor.js";
import { humanFacts, type HeldEvent } from "./human-facts.js";
import { EVENTS, HUMAN_STATIONS, PERSON, postEvent, putPlanning } from "./planning.js";

export interface Given {
  due: [string, string][];
  handLeft: boolean;
  /** Whether the model of this replay holds what the routing equations enqueue. */
  routed: boolean;
}

export class HumanReplay {
  private heldRunId = "";
  private dueEvents: [string, string][];
  private handStartLeft: boolean;
  readonly handled: HeldEvent[] = [];

  private constructor(readonly floor: ReplayedFloor, readonly given: Given) {
    this.dueEvents = given.due;
    this.handStartLeft = given.handLeft;
  }

  get runId(): string {
    return this.heldRunId;
  }

  get due(): [string, string][] {
    return this.dueEvents;
  }

  get handLeft(): boolean {
    return this.handStartLeft;
  }

  static async open(floor: ReplayedFloor, given: Given): Promise<HumanReplay> {
    const replay = new HumanReplay(floor, given);

    await putPlanning(floor);
    const { run } = await floor.runs.start({ lineId: "planning", repo: "github.com/re-cinq/floor", startItems: {} });

    replay.heldRunId = run.id;
    await floor.loop.pass();
    await replay.report("first", 1, { outcome: "success", produced: { draft: "text" } });

    return replay;
  }

  async report(nodeId: string, iteration: number, sent: Report, worker?: string): Promise<void> {
    const visit = await this.visitAt(nodeId, iteration);

    if (visit) await postEvent(this.floor, "station_run.reported", { visitId: visit.id, report: sent, worker });
  }

  /** A walk rule's report is a worker's on an open run, as the other replays take it. */
  async reportOpen(nodeId: string, iteration: number, outcome: string): Promise<void> {
    const [run, visit] = await Promise.all([this.floor.runs.get(this.runId), this.visitAt(nodeId, iteration)]);
    const produced: Record<string, string> = nodeId === "first" && outcome === "success" ? { draft: "text" } : {};

    if (!run!.finishedAt && visit?.report === null) await this.report(nodeId, iteration, { outcome, produced });
  }

  async cancel(): Promise<void> {
    const run = await this.floor.runs.get(this.runId);

    if (run!.finishedAt) return;
    await this.floor.runs.cancel(this.runId, "by hand");
    await this.floor.loop.pass();
  }

  async eventArrives(event: string, decision: string): Promise<void> {
    const eventId = await postEvent(this.floor, EVENTS[event]!, { runId: this.runId, decision });

    this.dueEvents = this.due.filter(([name, said]) => name !== event || said !== decision);
    this.handled.push({ eventId });
  }

  /** The start is one of a run that waits at that human visit: with none open there, nothing is asked for. */
  async startByHand(nodeId: string, waiting: { nodeId: string; iteration: number }): Promise<void> {
    const [run, visit] = await Promise.all([this.floor.runs.get(this.runId), this.visitAt(waiting.nodeId, waiting.iteration)]);

    if (run!.finishedAt || !isWaitingForPerson(visit)) return;
    const eventId = await postEvent(this.floor, `node.${nodeId}.start`, { runId: this.runId, requestedBy: PERSON });

    this.handStartLeft = false;
    this.handled.push({ eventId, found: visit!.id, nodeId });
  }

  read() {
    return humanFacts(this);
  }

  private async visitAt(nodeId: string, iteration: number): Promise<Visit | undefined> {
    const visits = await this.floor.runs.visits(this.runId);

    return visits.find((visit) => visit.nodeId === nodeId && visit.iteration === iteration);
  }
}

const isWaitingForPerson = (visit: Visit | undefined) => visit !== undefined && HUMAN_STATIONS.has(visit.nodeId) && visit.report === null;
