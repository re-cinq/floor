// One replay of a fanned run: each step is a report to the store, after which the visits its start events name are opened, as the dispatcher opens them.
import { Refusal } from "@re-cinq/floor-assembly-lines";
import type { EventQueue } from "../../packages/store/src/events.js";
import type { RunStore } from "../../packages/store/src/run-store.js";
import type { Report, Visit } from "../../packages/store/src/types.js";
import { factsOf } from "./fan-out-facts.js";
import { BODY, SOURCE, START_EVENTS, type SourceStart } from "./fan-out-lines.js";
import type { FanOutBackend, Seeded } from "./fan-out-stores.js";

export type BranchTerm = { branchRun: [string, string, number, number] };

interface NodeStart {
  runId: string;
  nodeId: string;
  iteration: number;
  branch?: number;
}

export interface GivenRun {
  name: string;
  source: SourceStart;
  nearCeiling: boolean;
  /** A person may still start the body by hand once the run has settled. */
  bodyByHand: boolean;
}

export class FanOutReplay {
  private readonly runs: RunStore;
  private readonly events: EventQueue;
  private redelivered: BranchTerm[] = [];
  /** The rounds of the body the walk had gone on from when a person cancelled the run: it goes on from no later one. */
  private passedAtCancel?: number[];
  private handRefused = false;
  private handLeft: boolean;

  private constructor(private readonly seeded: Seeded, private readonly given: GivenRun) {
    this.runs = seeded.floor.runs();
    this.events = seeded.floor.events();
    this.handLeft = given.bodyByHand;
  }

  static async open(backend: FanOutBackend, given: GivenRun): Promise<FanOutReplay> {
    const replay = new FanOutReplay(await backend.atSource(given.source), given);

    // The start events of the visits the seeding opened are taken, so that only what a step posts is delivered.
    await replay.takeStarts();

    return replay;
  }

  async read() {
    const facts = await factsOf({ ...this.seeded, ...this.given, passedAtCancel: this.passedAtCancel });

    const name = this.given.name;
    const hand = { fanoutHandLeft: this.handLeft ? [name] : [], fanoutHandRefused: this.handRefused ? [name] : [] };

    return { ...facts, ...hand, ...(!this.given.nearCeiling && { fanoutRedelivered: this.redelivered }) };
  }

  /** The real start by hand, which names no branch. The model takes one on a settled run only: on an open run the call is tried and must change nothing. */
  async startBodyByHand(): Promise<void> {
    const run = await this.runs.get(this.seeded.runId);
    const refused = await this.runs.openVisitByHand(this.seeded.runId, BODY, "a-person").then(
      () => false,
      (error: unknown) => refusedForItem(error),
    );

    if (!run!.finishedAt) return;
    this.handLeft = false;
    this.handRefused = refused;
  }

  sourceReports(round: number, written: Report): Promise<void> {
    return this.report((visit) => visit.nodeId === SOURCE && visit.iteration === round, written);
  }

  branchReports({ round, branch }: { round: number; branch: number }, written: Report): Promise<void> {
    return this.report((visit) => visit.nodeId === BODY && visit.iteration === round && visit.branch === branch - 1, written);
  }

  async cancel(): Promise<void> {
    const run = await this.runs.get(this.seeded.runId);

    if (run!.finishedAt) return;
    const { fanoutFolded, fanoutEmptyPass } = await this.read();

    this.passedAtCancel = [...fanoutFolded, ...fanoutEmptyPass].map(([, , round]) => round as number);
    await this.runs.cancel(this.seeded.runId, "no longer wanted");
  }

  /** Delivers again a start the walk did post. The dispatcher dead-letters one the store refuses, such as one of a settled run. */
  async redeliver(call: BranchTerm): Promise<void> {
    const [, nodeId, iteration, branch] = call.branchRun;
    const posted = await this.postedStart({ nodeId, iteration, branch: branch - 1 });

    if (!posted) return;
    await this.open(posted).catch((error: unknown) => {
      if (!(error instanceof Refusal)) throw error;
    });
    // The model walks one redelivery, of the first branch of a first round: any other must change nothing else.
    if (iteration === 1 && branch === 1) this.redelivered = [call];
  }

  private async postedStart(wanted: Omit<NodeStart, "runId">): Promise<NodeStart | undefined> {
    const listed = await this.events.listByRun(this.seeded.runId);
    const sent = listed.map((event) => event.payload as unknown as NodeStart);

    return sent.find((start) => start.nodeId === wanted.nodeId && start.iteration === wanted.iteration && start.branch === wanted.branch);
  }

  private async report(isReporting: (visit: Visit) => boolean, written: Report): Promise<void> {
    const visits = await this.runs.visits(this.seeded.runId);
    const reporting = visits.find(isReporting);

    if (!reporting) return;
    await this.runs.report(reporting.id, written);

    for (const posted of await this.takeStarts()) await this.open(posted);
  }

  private async takeStarts(): Promise<NodeStart[]> {
    const claimed = await this.events.claim({ names: START_EVENTS, limit: 500, claimedBy: "the-dispatcher" });

    await Promise.all(claimed.map((event) => this.events.ack(event.id)));

    return claimed.map((event) => event.payload as unknown as NodeStart);
  }

  private async open({ runId, nodeId, iteration, branch }: NodeStart): Promise<void> {
    await this.runs.openVisit(runId, nodeId, iteration, branch);
  }
}

function refusedForItem(error: unknown): true {
  if (error instanceof Refusal && error.message.includes("item")) return true;
  throw error;
}
