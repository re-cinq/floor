// One replay of a person's visit under the floor's loop: the upload its page makes through the route, the hours that pass and the loop's own pass, which reaps when it is due.
import type { LineBody, StationBody, Visit } from "@floor/store";
import { Dispatcher } from "../../apps/api/src/engine/dispatcher.js";
import { buildLoop, type FloorLoop } from "../../apps/api/src/engine/loop.js";
import { walkEventFacts } from "../agent-pods/walk-facts.js";
import { BYTES, HASHES, TYPES, heldFacts, type BytesName, type ModelVisit } from "./facts.js";
import { serviceHeaders, visitHeaders, type FloorBackend, type ReplayedFloor } from "./floor.js";
import { stopFacts } from "../dispatch/stop-facts.js";

const HOURS_PER_STEP = 16;
const MS_PER_HOUR = 3_600_000;
const STEP_MS = HOURS_PER_STEP * MS_PER_HOUR;
const BEGAN = new Date("2026-01-01T00:00:00Z").getTime();
const VISIT: ModelVisit = { stationRun: ["one", "reviewer", 1] };
const NAMES: BytesName[] = ["plan", "stray"];
const STATION: StationBody = { kind: "human", outcomes: ["success"], needs: [], produces: [{ name: "plan", kind: "file" }] };
const LINE: LineBody = { entry: "reviewer", exit: "done", args: {}, nodes: [{ id: "reviewer", station: "reviewer" }, { id: "marker" }, { id: "done" }], edges: [{ from: "reviewer", to: "marker", on: "success" }, { from: "marker", to: "done", on: "success" }] };

export interface Given {
  pageUploaded: BytesName[];
  serviceUploaded: BytesName[];
  uploadLeft: BytesName[];
  /** Whether the module has a replica that reaps: it has its own facts, which are read back. */
  reaps: boolean;
}

export class ReapReplay {
  private step = 0;
  private passedAt: number[] = [];
  private readonly reaped: [BytesName, number, number][] = [];
  private floor!: ReplayedFloor;
  private loop!: FloorLoop;
  private runId = "";
  private visitId = "";
  private uploadLeft: BytesName[] = [];
  private settledReportLeft = true;

  private constructor(private readonly given: Given) {}

  static async open(backend: FloorBackend, given: Given): Promise<ReapReplay> {
    const replay = new ReapReplay(given);

    replay.floor = await backend.empty(() => replay.now(), STEP_MS);
    await replay.begin();

    return replay;
  }

  /** Time leaves the step it is asked to leave, and no other: the clock of the replay is at one step only. */
  passTime(time: number): void {
    if (time === this.step) this.step += 1;
  }

  async pass(): Promise<void> {
    await this.loop.pass();
  }

  async upload(name: BytesName): Promise<void> {
    await this.store(name, visitHeaders(this.visitId));
    this.uploadLeft = this.uploadLeft.filter((waiting) => waiting !== name);
  }

  async report(outcome: "success" | "failed"): Promise<void> {
    // The page names in its report the file it has uploaded by then.
    const uploaded = await this.floor.deps.blobs.wasUploadedBy(this.visitId, HASHES.plan);
    const payload = { visitId: this.visitId, report: { outcome, produced: uploaded ? { plan: HASHES.plan } : {} } };

    await this.floor.server.inject({ method: "POST", url: "/events", headers: serviceHeaders(), payload: { name: "station_run.reported", payload } });
    await this.handleEvents();
    this.settledReportLeft &&= !(await this.reportedOnSettled());
  }

  async cancel(): Promise<void> {
    await this.floor.server.inject({ method: "POST", url: `/assembly-runs/${this.runId}/cancel`, headers: serviceHeaders(), payload: { reason: "the person said so" } });
  }

  private async reportedOnSettled(): Promise<boolean> {
    const visit = await this.floor.deps.runs.visit(this.visitId);

    return visit?.report !== null && (await this.floor.deps.runs.get(this.runId))?.outcome === "cancelled";
  }

  /** The loop's handling of what is queued, without its pass: a report must not reap. */
  private async handleEvents(): Promise<void> {
    const { runs, events, outside, schedules, clusters } = this.floor.deps;
    const dispatcher = new Dispatcher({ runs, events, outside, schedules, clusters, claimedBy: "the-replay" });

    while ((await dispatcher.tick()) > 0);
  }

  stop(): Promise<void> {
    return this.loop.stop();
  }

  async read() {
    const { deps } = this.floor;
    const stored = await Promise.all(NAMES.map(async (name) => ({ name, blob: await deps.blobs.get(HASHES[name]) })));

    const visits = await deps.runs.visits(this.runId);
    const { visitAbort, runEvent } = await walkEventFacts(deps.events, visits, "one", visitTerm);

    return {
      now: [this.step],
      visit: visits.map((visit) => [visitTerm(visit), standingOf(visit.report?.outcome)]),
      visitAbort,
      runEvent,
      settledReportLeft: this.settledReportLeft ? ["one"] : [],
      reportedOnSettled: this.settledReportLeft ? [] : [[VISIT, "cancelled"]],
      ...(await this.uploadFacts()),
      sweepUploadLeft: this.uploadLeft.map((name) => [name, VISIT]),
      sweepStoredAt: stored.flatMap(({ name, blob }) => (blob ? [[name, stepOf(blob.createdAt)]] : [])),
      run: [["one", "reviewed", await this.runState()]],
      ...stopFacts("one", (await deps.runs.get(this.runId))!),
      ...(await heldFacts(deps, NAMES)),
      ...this.moduleFacts(),
    };
  }

  /** An upload of a reported visit whose report does not name it came too late for the report. */
  private async uploadFacts() {
    const { blobs, runs } = this.floor.deps;
    const report = (await runs.visit(this.visitId))?.report;
    const named = Object.values(report?.produced ?? {});
    const held = await Promise.all(NAMES.map(async (name) => ((await blobs.wasUploadedBy(this.visitId, HASHES[name])) ? [name] : [])));
    const isLate = (name: BytesName) => Boolean(report) && !named.includes(HASHES[name]);
    const factsOfNames = (names: BytesName[]) => names.map((name) => [name, VISIT]);
    const uploaded = held.flat();

    return { sweepUploadFor: factsOfNames(uploaded.filter((name) => !isLate(name))), sweepUploadedLate: factsOfNames(uploaded.filter(isLate)) };
  }

  /** Each module has facts the other knows nothing of. */
  private moduleFacts() {
    if (!this.given.reaps) return {};

    return {
      sweepBlobReaped: this.reaped,
      sweepReapPass: this.passedAt.map((step) => ["leader", step]),
    };
  }

  private async begin(): Promise<void> {
    const { deps } = this.floor;

    this.uploadLeft = this.given.uploadLeft;
    await deps.definitions.put("station", "reviewer", STATION);
    await deps.definitions.put("line", "reviewed", LINE);
    const { run } = await deps.runs.start({ lineId: "reviewed", repo: "r", startItems: {} });
    const { visit } = await deps.runs.openVisit(run.id, "reviewer", 1);

    this.runId = run.id;
    this.visitId = visit.id;
    for (const name of this.given.pageUploaded) await this.store(name, visitHeaders(visit.id));
    for (const name of this.given.serviceUploaded) await this.store(name, serviceHeaders());
    this.watchReaps();
    this.loop = buildLoop(deps, "the-replay");
  }

  /** The reap is the loop's own call of the store; the replay only notes when it was made and what it answered. */
  private watchReaps(): void {
    const { blobs } = this.floor.deps;
    const reap = blobs.reapUnreferenced.bind(blobs);

    blobs.reapUnreferenced = async (storedBefore) => {
      const held = await Promise.all(NAMES.map(async (name) => ({ name, blob: await blobs.get(HASHES[name]) })));
      const reaped = await reap(storedBefore);

      for (const { name, blob } of held) if (reaped.includes(HASHES[name])) this.reaped.push([name, stepOf(blob!.createdAt), this.step]);
      this.passedAt = [this.step];

      return reaped;
    };
  }

  private async store(name: BytesName, headers: Record<string, string>): Promise<void> {
    await this.floor.server.inject({ method: "POST", url: "/blobs", headers: { ...headers, "content-type": TYPES.pdf! }, payload: BYTES[name] });
    await this.floor.date(HASHES[name], this.now());
  }

  private async runState() {
    const run = (await this.floor.deps.runs.get(this.runId))!;

    return run.outcome ? { settled: run.outcome } : "open";
  }

  private now(): Date {
    return new Date(BEGAN + this.step * STEP_MS);
  }
}

function visitTerm({ nodeId, iteration }: Visit) {
  return { stationRun: ["one", nodeId, iteration] };
}

function stepOf(storedAt: Date): number {
  return (storedAt.getTime() - BEGAN) / STEP_MS;
}

function standingOf(outcome: string | undefined): string {
  if (outcome === undefined) return "open";

  return outcome === "success" ? "succeeded" : outcome;
}
