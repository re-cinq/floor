// One replay of a stop: the run on stores of its own, and the steps of the workers, the loop and the person. Each step calls the code and nothing here decides what the code answers.
import type { Visit } from "@floor/store";
import { factsOf, heldBy, nameOf, type Bookkeeping, type VisitName } from "./stopping-facts.js";
import { DISPATCH, REPORTED, RUN_SETTLED, RUN_STARTED, claimOfVisit, handle } from "./stopping-queue.js";
import type { ReplayedStores, StoreBackend } from "./stopping-stores.js";
import { WORKER, begin, openNext, reportFirst, settleAbort, type World } from "./stopping-world.js";

const START_MS = Date.parse("2026-01-01T00:00:00Z");
const SECOND_MS = 1_000;

export class StoppingReplay {
  private seconds = 0;
  private stores!: ReplayedStores;
  private runId = "";
  private readonly kept: Bookkeeping = { claimedOpen: new Set(), agents: new Set(), extraLeft: true, reportLeft: false };

  private constructor() {}

  static async open(backend: StoreBackend, world: World & { agentResource: VisitName[]; routingReportLeft: true[] }): Promise<StoppingReplay> {
    const replay = new StoppingReplay();

    replay.stores = await backend.empty(() => new Date(START_MS + replay.seconds * SECOND_MS));
    replay.runId = await begin(replay.stores);
    replay.kept.reportLeft = world.routingReportLeft.length > 0;
    await replay.arrive(world);

    return replay;
  }

  async cancel(): Promise<void> {
    this.seconds += 1;
    await this.stores.runs.cancel(this.runId, "not needed");
  }

  async claimDispatch(call: VisitName): Promise<void> {
    const visit = await this.visitOf(call);

    this.seconds += 1;
    if (!visit || !(await claimOfVisit(this.stores.events, DISPATCH, visit, WORKER))) return;
    this.kept.extraLeft = false;
    if (visit.report === null) this.kept.claimedOpen.add(visit.id);
  }

  /** A worker reports on its open visit; a late post is not what this replay is about. */
  async postReport(call: VisitName): Promise<void> {
    const visit = await this.visitOf(call);

    this.seconds += 1;
    if (!visit || visit.report !== null) return;
    await this.stores.events.enqueue({ name: REPORTED, payload: { visitId: visit.id, report: { outcome: "success" } }, dedupeKey: `${REPORTED}:${visit.id}`, runId: this.runId });
    this.kept.reportLeft = false;
  }

  /** The walk posts the start of the next node, and the loop opens it; a stopped run has posted none. */
  async writeReport(): Promise<void> {
    this.seconds += 1;
    if (!(await this.stores.events.pendingByName(REPORTED))) return;
    await handle(this.stores, REPORTED);
    const { run } = await heldBy(this.stores, this.runId);

    if (run.finishedAt === null) await openNext(this.stores);
  }

  async handleRunStarted(): Promise<void> {
    await this.handleOnce(RUN_STARTED);
  }

  async startFollower(): Promise<void> {
    await this.handleOnce(RUN_SETTLED);
  }

  async holderClaimsAbort(call: VisitName): Promise<void> {
    const visit = await this.visitOf(call);

    if (visit && (await this.claimAbort(visit, WORKER))) this.kept.agents.delete(visit.id);
  }

  /** Another worker than the holder: there is one only while somebody holds an Agent for the visit. */
  async otherClaimsAbort(call: VisitName): Promise<void> {
    const visit = await this.visitOf(call);

    if (visit && this.kept.agents.has(visit.id)) await this.claimAbort(visit, "another-worker");
  }

  read() {
    return factsOf(this.stores, this.runId, this.kept);
  }

  private async arrive({ visit, visitDispatch, agentResource }: World & { agentResource: VisitName[] }): Promise<void> {
    const standings = new Map(visit.map(([{ stationRun }, standing]) => [stationRun[1], standing]));

    if (standings.get("worked") === "succeeded") await this.arriveReported();
    if (standings.get("next") === "open") await openNext(this.stores);
    for (const call of agentResource) this.kept.agents.add((await this.visitOf(call))!.id);
    for (const [call] of visitDispatch.filter(([, standing]) => standing === "claimed")) await this.claimDispatch(call);
    this.kept.extraLeft = true;
  }

  private async arriveReported(): Promise<void> {
    const [first] = await this.stores.runs.visits(this.runId);

    this.seconds += 1;
    await reportFirst(this.stores, this.runId);
    this.kept.claimedOpen.add(first!.id);
  }

  private async claimAbort(visit: Visit, claimedBy: string): Promise<boolean> {
    this.seconds += 1;
    if (!(await settleAbort(this.stores, visit, claimedBy))) return false;
    this.kept.extraLeft = false;

    return true;
  }

  private async handleOnce(name: string): Promise<void> {
    this.seconds += 1;
    const waiting = await this.stores.events.pendingByName(name);

    if (!waiting) return;
    await handle(this.stores, name);
    this.kept.extraLeft = false;
  }

  private async visitOf(call: VisitName): Promise<Visit | undefined> {
    const visits = await this.stores.runs.visits(this.runId);

    return visits.find((visit) => JSON.stringify(nameOf(visit)) === JSON.stringify(call));
  }
}
