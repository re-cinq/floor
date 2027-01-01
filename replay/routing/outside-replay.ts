// One replay of events from outside: each step posts its event and lets the floor's loop handle it, and remembers which rule posted it so that the event's fate can be read back.
import { randomUUID } from "node:crypto";
import type { Payload } from "@re-cinq/floor-assembly-lines";
import { PERSON, openVisitAt, reportOnOpenRun, runLoop, type Harness } from "../ending/world.js";
import { outsideFacts } from "./outside-facts.js";
import { FOLLOW_LINE, REVIEW_DONE, SUBJECT_KEY, openWorld, type World } from "./outside-worlds.js";

export type Call = { stationRun: [string, string, number] };

export type Kind = "iteration" | "by-id" | "by-subject" | "unfound" | "unknown-run" | "bad-run" | "answer-and-start" | "redelivery";

export interface Posted {
  kind: Kind;
  eventId: string;
  run?: string;
  call?: Call;
  /** What the floor showed when the event was posted: no run for the subject, or a visit that had reported. */
  notFound?: boolean;
  reported?: boolean;
  /** The run the event names was open when it was posted. */
  runOpen?: boolean;
  /** The lines that declare the event started a run while it was handled. */
  started?: boolean;
}

export class OutsideReplay {
  readonly posted: Posted[] = [];
  readonly found: [Call, string][] = [];
  readonly idle = new Map<string, string>();
  private handStarts: string[];

  private constructor(readonly harness: Harness, readonly runs: Map<string, string>, world: World) {
    this.handStarts = world === "redelivery" ? ["first"] : [];
    if (world === "unheld") this.idle.set("two", randomUUID());
  }

  get handLeft(): string[] {
    return this.handStarts;
  }

  static async open(harness: Harness, world: World): Promise<OutsideReplay> {
    return new OutsideReplay(harness, await openWorld(harness, world), world);
  }

  async cancel(run: string): Promise<void> {
    const held = await this.harness.runs().get(this.runs.get(run)!);

    if (held!.finishedAt) return;
    await this.harness.runs().cancel(held!.id, "by hand");
    await runLoop(this.harness);
  }

  /** A start that names an iteration: the one after the run's newest visit. */
  async startNamingIteration(run: string): Promise<void> {
    const visits = await this.harness.runs().visits(this.runs.get(run)!);
    const newest = visits.at(-1)!;
    const iteration = newest.iteration + 1;

    await this.post({ kind: "iteration", run, call: { stationRun: [run, newest.nodeId, iteration] } }, `node.${newest.nodeId}.start`, { runId: newest.runId, iteration });
  }

  async reportByRunId(run: string): Promise<void> {
    const runId = this.runs.get(run) ?? this.idle.get(run)!;
    const held = await this.harness.runs().get(runId);

    await this.post({ kind: "by-id", run, runOpen: held !== null && held.finishedAt === null }, REVIEW_DONE, { runId });
  }

  answerByRunId(call: Call): Promise<void> {
    return this.post({ kind: "answer-and-start", call }, REVIEW_DONE, { runId: this.runs.get(call.stationRun[0])! });
  }

  answerBySubject(): Promise<void> {
    return this.post({ kind: "by-subject" }, REVIEW_DONE, { subjectKey: SUBJECT_KEY });
  }

  async noteOnSubject(): Promise<void> {
    const holding = await this.harness.runs().openRunBySubject(null, SUBJECT_KEY);

    await this.post({ kind: "unfound", notFound: holding === null }, "ticket.noted", { subjectKey: SUBJECT_KEY });
  }

  noteUnknownRun(run: string): Promise<void> {
    return this.post({ kind: "unknown-run", run }, "ticket.noted", { runId: this.idle.get(run)! });
  }

  noteBadRun(): Promise<void> {
    return this.post({ kind: "bad-run" }, REVIEW_DONE, { runId: "not-a-run-id" });
  }

  /** The model's start by hand is one that finds a human visit to close: with none open, nothing is asked for. */
  async startByHand(station: string): Promise<void> {
    const runId = this.runs.get("one")!;
    const [reviewing, run] = await Promise.all([openVisitAt(this.harness, runId, "reviewer"), this.harness.runs().get(runId)]);

    if (run!.finishedAt || !reviewing) return;
    this.found.push([{ stationRun: ["one", "reviewer", reviewing.iteration] }, station]);
    this.handStarts = this.handStarts.filter((left) => left !== station);
    await this.harness.events().enqueue({ name: `node.${station}.start`, payload: { runId, requestedBy: PERSON } });
    await runLoop(this.harness);
  }

  /** The start event of the visit a start by hand opened, posted a second time. */
  async redeliver(call: Call): Promise<void> {
    const [run, nodeId, iteration] = call.stationRun;
    const visits = await this.harness.runs().visits(this.runs.get(run)!);
    const opened = visits.find((visit) => visit.nodeId === nodeId && visit.iteration === iteration)!;

    await this.post({ kind: "redelivery", call, reported: opened.report !== null }, `node.${nodeId}.start`, { runId: opened.runId, requestedBy: PERSON });
  }

  report(nodeId: string, outcome: string, run: string): Promise<void> {
    return reportOnOpenRun(this.harness, this.runs.get(run)!, nodeId, outcome);
  }

  read() {
    return outsideFacts(this);
  }

  private async post(record: Omit<Posted, "eventId">, name: string, payload: Payload): Promise<void> {
    const before = await this.followers();
    const { id } = await this.harness.events().enqueue({ name, payload });

    await runLoop(this.harness);
    this.posted.push({ ...record, eventId: id, started: (await this.followers()) > before });
  }

  private async followers(): Promise<number> {
    const { items: listed } = await this.harness.runs().list({ lineId: FOLLOW_LINE }, { limit: 100 });

    return listed.length;
  }
}
