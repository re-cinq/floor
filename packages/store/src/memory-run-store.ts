// The runs in memory, for runs with no database: its behaviour mirrors the SQL in sql.ts and assembly-run-store.ts and changes with them.

import { enforce, nodeStartedBy, type Transition } from "@re-cinq/floor-assembly-lines";
import { canonicalRepo, repoLineId } from "./repo-name.js";
import { lineOfRun } from "./line-of-run.js";
import { pageOfRuns } from "./memory-run-list.js";
import { newRun } from "./memory-new-run.js";
import type { VisitFilter } from "./rows.js";
import { bagReaders, type BagReaders } from "./bag.js";
import type { BlobStorage } from "./blobs.js";
import type { DefinitionCatalog } from "./definitions.js";
import type { EventQueue } from "./events.js";
import { appendToJournal, type EnteredListener, type JournalEvent, type MemoryJournalState } from "./memory-journal-feed.js";
import { MemoryRunLock } from "./memory-run-lock.js";
import { parkSeries } from "./memory-park-metrics.js";
import { stationKindsOfVisits } from "./memory-station-kinds.js";
import { findRun, givenUpVisitsOf, openRunBySubject, runOnSubject, storedRunOf, subjectLockKey, visitsOfRun, type MemoryRunState } from "./memory-run-state.js";
import { clearTheWayByHand } from "./memory-reopen.js";
import { MemoryVisitHistory } from "./memory-visit-history.js";
import { currentNodeOfVisits, existingOrRefuse, isOverdue, newVisit, toOpenVisit, visitOf, visitsMatching, type StoredVisit } from "./memory-open-visit.js";
import { OpenVisitResolver, type OpenContext, type OpenRequest } from "./open-visit.js";
import type { RunMetrics } from "./metrics-sql.js";
import type { GivenUpVisit, OpenVisitResult, RunStore } from "./run-store.js";
import type { Page, PageOf, RunFilter, RunStart, StartResult, StartRunInput } from "./run-shapes.js";
import { announceStart, scheduleOfNewRun } from "./start-args.js";
import { enforceFilesHeld, enforceStartableByHand, prepareStart, type PreparedStart } from "./start-line.js";
import { advanceRun, announceSettled, announceStop, nextTransitionOf, settleInputFor } from "./run-advance.js";
import { settled, type SettleInput } from "./run-settling.js";
import type { RecordTrail } from "./records.js";
import { runReportEffects } from "./report-effects.js";
import { applyReport } from "./visit-report.js";
import { countQuantities } from "./memory-run-metrics.js";
import { humanWaits } from "./memory-human-metrics.js";
import { claimLatencies, runDurations, visitDurations } from "./memory-run-histograms.js";
import { costSeriesOf, missingCostOf } from "./memory-run-costs.js";
import { trailsByVisit } from "./memory-costs.js";
import { catalogsTaking, unrunnableModelRefusal } from "./unrunnable-model.js";
import { liveClusters, type MemoryClusterState } from "./memory-clusters.js";
import type { MemoryEventState } from "./memory-events.js";
import type { MemoryRecordState } from "./memory-records.js";
import type { LineBody, Report, Run, Visit } from "./types.js";

export interface MemoryRunStoreDeps {
  state: MemoryRunState;
  /** Shared by every store over the same state, as every connection shares the row lock. */
  lock: MemoryRunLock;
  now: () => Date;
  definitions: DefinitionCatalog;
  events: EventQueue;
  blobs: BlobStorage;
  records: RecordTrail;
  journal: MemoryJournalState;
  /** The one way the notifier hears of a journal row or a run started. */
  onEntered: EnteredListener;
  /** What the metrics read raw: every event's claim and ack, every visit's records. */
  eventState: MemoryEventState;
  recordState: MemoryRecordState;
  clusterState: MemoryClusterState;
}

export class MemoryRunStore implements RunStore {
  private readonly openVisitResolver: OpenVisitResolver;
  readonly bag: BagReaders["bag"];
  readonly bagOf: BagReaders["bagOf"];

  constructor(private readonly deps: MemoryRunStoreDeps) {
    ({ bag: this.bag, bagOf: this.bagOf } = bagReaders({ runs: this, definitions: deps.definitions }));
    this.openVisitResolver = new OpenVisitResolver({
      history: new MemoryVisitHistory(deps.state),
      blobs: deps.blobs,
      definitions: deps.definitions,
      now: deps.now,
      visits: (runId) => this.visits(runId),
      bag: (runId) => this.bag(runId),
    });
  }

  async start(input: StartRunInput): Promise<StartResult> {
    const prepared = await prepareStart(this.deps.definitions, input, (files) => this.enforceBlobsKept(files));
    const { subjectKey } = prepared;

    return subjectKey === null ? this.joinOrCreateRun(input, prepared) : this.deps.lock.run(subjectLockKey(input.repo, subjectKey), () => this.joinOrCreateRun(input, prepared));
  }

  private async joinOrCreateRun(input: StartRunInput, prepared: PreparedStart): Promise<StartResult> {
    const { subjectKey } = prepared;
    const existing = subjectKey === null ? undefined : openRunBySubject(this.deps.state, input.repo, subjectKey);

    if (existing) return { run: structuredClone(existing.run), joined: true };

    const schedule = (await scheduleOfNewRun(input, (runId) => this.startOf(runId))) ?? null;
    const run = newRun(input, prepared, this.deps.now());

    this.deps.state.runs.push({ run, schedule });
    this.deps.onEntered(run.id, "run_started");
    const ports = { events: this.deps.events, settle: async (settle: SettleInput) => this.settleRun(settle), definitions: this.deps.definitions, now: this.deps.now() };
    const announced = await announceStart(ports, run, prepared);

    return { run: structuredClone(announced), joined: false };
  }

  async startOf(runId: string): Promise<RunStart | null> {
    const stored = findRun(this.deps.state, runId);

    if (!stored) return null;

    return stored.schedule === null ? { kind: "service" } : { kind: "schedule", name: stored.schedule };
  }

  private async enforceBlobsKept(files: Record<string, string>): Promise<void> {
    const hashes = Object.values(files);
    const kept = await Promise.all(hashes.map(async (hash) => ((await this.deps.blobs.get(hash)) ? [hash] : [])));

    enforceFilesHeld(files, new Set(kept.flat()));
  }

  async get(runId: string): Promise<Run | null> {
    const stored = findRun(this.deps.state, runId);

    return stored ? structuredClone(stored.run) : null;
  }

  async list(filter: RunFilter, page: Page): Promise<PageOf<Run>> {
    return pageOfRuns(this.deps.state.runs.map(({ run }) => run), filter, page);
  }

  async cancel(runId: string, reason: string): Promise<Run> {
    return this.stop({ runId, outcome: "cancelled", reason });
  }

  async fail(runId: string, reason: string): Promise<Run> {
    return this.stop({ runId, outcome: "error", reason });
  }

  private async stop(stop: { runId: string; outcome: string; reason: string }): Promise<Run> {
    return this.deps.lock.run(stop.runId, async () => {
      const run = this.settleRun({ ...stop, now: this.deps.now() });
      const openVisits = visitsOfRun(this.deps.state, stop.runId).filter((visit) => visit.report === null);

      const runEvents = await this.deps.events.listByRun(stop.runId);

      await announceStop(this.deps.events, run, openVisits.map((visit) => toOpenVisit(visit, runEvents)));

      return run;
    });
  }

  async next(runId: string): Promise<Transition> {
    const { transition } = await this.walk(runId);

    return transition;
  }

  private async walk(runId: string): Promise<{ run: Run; line: LineBody; transition: Transition }> {
    const { run, line } = await this.lineOf(runId);
    const transition = await nextTransitionOf(this.deps.definitions, { run, line, visits: await this.visits(runId) });

    return { run, line, transition };
  }

  private async lineOf(runId: string): Promise<{ run: Run; line: LineBody }> {
    return lineOfRun({ definitions: this.deps.definitions, runById: (id) => this.get(id) }, runId);
  }

  async nodeStartedBy(runId: string, eventName: string): Promise<string | null> {
    const { line } = await this.lineOf(runId);

    return nodeStartedBy(line, eventName)?.id ?? null;
  }

  async settle(runId: string): Promise<Run> {
    const settled = this.settleRun(settleInputFor(runId, await this.next(runId), this.deps.now()));

    await announceSettled(this.deps.events, settled);

    return settled;
  }

  private settleRun(input: SettleInput): Run {
    const stored = storedRunOf(this.deps.state, input.runId);

    const settling = settled(stored.run, input);

    Object.assign(stored.run, settling);
    this.appendToRunJournal(input.runId, { kind: "run_settled", settling });

    return structuredClone(stored.run);
  }

  async openVisit(runId: string, nodeId: string, iteration: number, branch?: number): Promise<OpenVisitResult> {
    const { run, line } = await this.lineOf(runId);

    enforce(!run.finishedAt, `run "${runId}" is already finished`);

    return this.openNode({ run, line, nodeId, iteration, branch });
  }

  /** A start from outside the walk, as in SQL: the node's open visit if it has one, else its next iteration after clearing the way, all under the run lock with every refusal before any change. */
  async openVisitByHand(runId: string, nodeId: string, requestedBy: string): Promise<OpenVisitResult> {
    const { visit, context } = await this.deps.lock.run(runId, async () => {
      const { run, line } = await this.lineOf(runId);

      enforceStartableByHand(line, nodeId);
      const nodeVisits = visitsOfRun(this.deps.state, runId).filter((candidate) => candidate.nodeId === nodeId);
      const openVisit = nodeVisits.find((candidate) => candidate.report === null);

      if (openVisit && !run.finishedAt) return { visit: openVisit, context: undefined };
      const iteration = Math.max(0, ...nodeVisits.map((candidate) => candidate.iteration)) + 1;
      const opening = await this.openVisitResolver.resolve({ run, line, nodeId, iteration, requestedBy });

      await clearTheWayByHand(run, { ...this.deps, requestedBy });
      const opened = newVisit(runId, opening, this.deps.now());

      this.pushVisit(opened);

      return { visit: opened, context: opening };
    });

    if (!context) return { visit: visitOf(visit), created: false };
    await this.dispatchOpened(visit, context);

    return { visit: visitOf(visit), created: true };
  }

  private async openNode(request: OpenRequest): Promise<OpenVisitResult> {
    const runId = request.run.id;
    const context = await this.openVisitResolver.resolve(request);

    // No await from this check to the push: two concurrent opens cannot both pass.
    const existing = existingOrRefuse(visitsOfRun(this.deps.state, runId), context);

    if (existing) return { visit: visitOf(existing), created: false };

    const visit = newVisit(runId, context, this.deps.now());

    this.pushVisit(visit);

    await this.dispatchOpened(visit, context);

    return { visit: visitOf(visit), created: true };
  }

  private async dispatchOpened(visit: StoredVisit, context: OpenContext): Promise<void> {
    if (!context.stationHash) {
      await this.report(visit.id, { outcome: "success" });

      return;
    }

    const error = unrunnableModelRefusal(context, catalogsTaking(liveClusters(this.deps.clusterState, this.deps.now()), context.dispatchTags));

    if (error) {
      await this.report(visit.id, { outcome: "failed", error });

      return;
    }

    if (context.dispatchTags.length === 0) return;

    await this.deps.events.enqueue({ name: "station_run.dispatch", payload: { visitId: visit.id }, tags: context.dispatchTags, runId: visit.runId });
  }

  async report(visitId: string, report: Report, worker?: string): Promise<Visit> {
    const stored = this.deps.state.visits.find((candidate) => candidate.id === visitId);

    enforce(stored, `no visit "${visitId}"`);

    // Branches of a fan-out report at the same moment: one at a time, each sees the others' reports, so exactly one of them launches the join.
    return this.deps.lock.run(stored.runId, async () => {
      const isFirstReport = stored.report === null;

      Object.assign(stored, applyReport(stored, { visitId, report, worker, now: this.deps.now() }));
      if (isFirstReport) this.appendToRunJournal(stored.runId, { kind: "visit_reported", visitId });
      const visit = visitOf(stored);

      if (!isFirstReport) return visit;

      await runReportEffects({ events: this.deps.events, records: this.deps.records, now: this.deps.now(), visit, report, runById: (id) => this.get(id) });
      await this.advance(visit.runId, { visitId });

      return visit;
    });
  }

  private async advance(runId: string, causedBy: { visitId: string }): Promise<void> {
    const { run, line, transition } = await this.walk(runId);

    await advanceRun({ events: this.deps.events, settle: async (input) => this.settleRun(input) }, { run, line, transition, now: this.deps.now() }, causedBy);
  }

  async visits(runId: string, filter: VisitFilter = {}): Promise<Visit[]> {
    const stationHashes = filter.station === undefined ? undefined : new Set((await this.deps.definitions.versions("station", filter.station)).map(({ hash }) => hash));

    return visitsMatching(visitsOfRun(this.deps.state, runId), { stationHashes, since: filter.since });
  }

  async hasOpenRun(lineId: string): Promise<boolean> {
    return this.deps.state.runs.some(({ run }) => run.lineId === lineId && run.finishedAt === null);
  }

  async hasOpenRunOfRepoLine(lineId: string, repo: string): Promise<boolean> {
    const own = new Set((await this.deps.definitions.versions("repo_line", repoLineId(lineId, repo))).map(({ hash }) => hash));

    return this.deps.state.runs.some(({ run }) => run.lineId === lineId && run.repo === canonicalRepo(repo) && run.finishedAt === null && own.has(run.lineHash));
  }

  async currentNode(runId: string): Promise<string | null> {
    return currentNodeOfVisits(visitsOfRun(this.deps.state, runId));
  }

  async overdueVisits(now: Date): Promise<Visit[]> {
    return this.deps.state.visits.filter((visit) => isOverdue(visit, now)).map(visitOf);
  }

  async visitsGivenUp(): Promise<GivenUpVisit[]> {
    return givenUpVisitsOf(this.deps.state, this.deps.eventState.events);
  }

  async extendDeadline(visitId: string, deadline: Date): Promise<void> {
    const stored = this.deps.state.visits.find((candidate) => candidate.id === visitId);

    if (stored?.report === null) stored.deadline = deadline;
  }

  async metrics(now: Date): Promise<RunMetrics> {
    const { state, definitions } = this.deps;
    const stationKinds = await stationKindsOfVisits(definitions, state.visits);
    const runs = state.runs.map(({ run }) => run);
    const trails = trailsByVisit(this.deps.recordState);
    const counts = countQuantities({ runs, visits: state.visits, stationKinds, now, trails });
    const costScene = { runs, visits: state.visits, trails };

    return {
      ...counts,
      runDurations: runDurations(runs),
      visitDurations: visitDurations(runs, state.visits),
      parks: await parkSeries(definitions, runs, state.visits),
      humanWaits: humanWaits({ runs, visits: state.visits, stationKinds }),
      claimLatencies: claimLatencies(this.deps.eventState.events, now),
      costs: costSeriesOf(costScene),
      missingCost: missingCostOf(costScene),
    };
  }

  async visit(visitId: string): Promise<Visit | null> {
    const stored = this.deps.state.visits.find((candidate) => candidate.id === visitId);

    return stored ? visitOf(stored) : null;
  }

  async visitsByIds(visitIds: string[]): Promise<Visit[]> {
    return this.deps.state.visits.filter((visit) => visitIds.includes(visit.id)).map(visitOf);
  }

  async openRunBySubject(repo: string | null, subjectKey: string): Promise<Run | null> {
    const stored = runOnSubject(this.deps.state, repo, subjectKey);

    return stored ? structuredClone(stored.run) : null;
  }

  private appendToRunJournal(runId: string, event: JournalEvent): void {
    appendToJournal(this.deps.journal, runId, event, { enteredAt: this.deps.now(), onEntered: this.deps.onEntered });
  }

  /** The one way a visit comes to exist, as the insert into station_runs is: the journal's visit_opened follows it. */
  private pushVisit(visit: StoredVisit): void {
    this.deps.state.visits.push(visit);
    this.appendToRunJournal(visit.runId, { kind: "visit_opened", visitId: visit.id });
  }
}
