// The one object through which a run's state is read and changed. See docs/assembly_run_storage.md, "The store", and README.md.

import type { Pool, PoolClient } from "pg";
import { DefinitionsStore } from "./definitions.js";
import { BlobsStore } from "./blobs.js";
import { PgVisitHistory } from "./visit-history.js";
import { unrunnableModelError } from "./unrunnable-model.js";
import { EventStore } from "./events.js";
import { RecordsStore } from "./records.js";
import { advanceRun, announceSettled, announceStop, nextTransitionOf, settleInputFor } from "./run-advance.js";
import { bagReaders, type BagReaders } from "./bag.js";
import { announceStart, scheduleOfNewRun } from "./start-args.js";
import { clearTheWayByHand, refuseBesideOpenRun } from "./reopen-run.js";
import { enforce, nodeStartedBy, type Transition } from "@re-cinq/floor-assembly-lines";
import { runReportEffects } from "./report-effects.js";
import { OpenVisitResolver, type OpenContext, type OpenRequest } from "./open-visit.js";
import { enforceFilesExist, enforceStartableByHand, prepareStart, type PreparedStart } from "./start-line.js";
import { lineOfRun } from "./line-of-run.js";
import type { SettleInput } from "./run-settling.js";
import { encodeRunCursor } from "./run-cursor.js";
import { getWith, toRun, visitWith, visitsByIdsWith, visitsWith, withTransaction, type ListedRunRow, type Queryable, type VisitFilter } from "./rows.js";
import {
  currentNodeOf,
  enforceNoOtherOpenVisit,
  givenUpVisitRows,
  insertRun,
  insertVisit,
  listQuery,
  lineHasOpenRun,
  repoLineHasOpenRun,
  lockRun,
  nodeVisitCount,
  openRunBySubject,
  openVisitRows,
  overdueVisitRows,
  extendVisitDeadline,
  runStartOf,
  settleRun,
  writeReport,
} from "./sql.js";
import { runMetricsSnapshot, type RunMetrics } from "./metrics-sql.js";
import type { LineBody, Report, Run, Visit } from "./types.js";
import type { GivenUpVisit, OpenVisitResult, RunStore } from "./run-store.js";
import type { Page, PageOf, RunFilter, RunStart, StartResult, StartRunInput } from "./run-shapes.js";

export type { GivenUpVisit, OpenVisitResult, RunStore } from "./run-store.js";

export interface AssemblyRunStoreDeps {
  pool: Pool;
  now?: () => Date;
}

export class AssemblyRunStore implements RunStore {
  private readonly definitions: DefinitionsStore;
  private readonly openVisitResolver: OpenVisitResolver;
  readonly bag: BagReaders["bag"];
  readonly bagOf: BagReaders["bagOf"];

  constructor(private readonly deps: AssemblyRunStoreDeps) {
    this.definitions = new DefinitionsStore({ connection: deps.pool });
    ({ bag: this.bag, bagOf: this.bagOf } = bagReaders({ runs: this, definitions: this.definitions }));
    this.openVisitResolver = new OpenVisitResolver({
      history: new PgVisitHistory(deps.pool),
      blobs: new BlobsStore({ connection: deps.pool, now: this.now.bind(this) }),
      definitions: this.definitions,
      now: this.now.bind(this),
      visits: (runId) => this.visits(runId),
      bag: this.bag.bind(this),
    });
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  private eventsOn(connection: Queryable): EventStore {
    return new EventStore({ connection, now: this.deps.now });
  }

  async start(input: StartRunInput): Promise<StartResult> {
    const prepared = await prepareStart(this.definitions, input, (files) => enforceFilesExist(this.deps.pool, files));

    return withTransaction(this.deps.pool, (client) => this.startInTransaction(client, prepared));
  }

  private async startInTransaction(client: PoolClient, prepared: PreparedStart): Promise<StartResult> {
    const schedule = await scheduleOfNewRun(prepared.input, (runId) => runStartOf(client, runId));
    const inserted = await insertRun(client, { ...prepared.input, schedule }, { lineHash: prepared.lineHash, subjectKey: prepared.subjectKey, createdAt: this.now() });

    if (inserted) {
      const ports = { events: this.eventsOn(client), settle: (settle: SettleInput) => settleRun(client, settle), definitions: this.definitions, now: this.now() };

      return { run: await announceStart(ports, inserted, prepared), joined: false };
    }

    const existing = await openRunBySubject(client, prepared.input.repo, prepared.subjectKey!);

    return { run: existing!, joined: true };
  }

  async get(runId: string): Promise<Run | null> {
    return getWith(this.deps.pool, runId);
  }

  /** How the run was started: by one of the floor's schedules, or by a service. Null for a run that is not there. */
  async startOf(runId: string): Promise<RunStart | null> {
    return runStartOf(this.deps.pool, runId);
  }

  async list(filter: RunFilter, page: Page): Promise<PageOf<Run>> {
    const { text, values } = listQuery(filter, page);
    const { rows } = await this.deps.pool.query(text, values);
    const last: ListedRunRow | undefined = rows.at(-1);

    return { items: rows.map((row) => toRun(row)), nextCursor: last && rows.length === page.limit ? encodeRunCursor({ createdAt: last.cursor_created_at, id: last.id }) : null };
  }

  async cancel(runId: string, reason: string): Promise<Run> {
    return withTransaction(this.deps.pool, (client) => this.stopInTransaction(client, { runId, outcome: "cancelled", reason }));
  }

  /** Ends a run that cannot go on (a node that can never open, for instance), the same way cancel does but as `error`. */
  async fail(runId: string, reason: string): Promise<Run> {
    return withTransaction(this.deps.pool, (client) => this.stopInTransaction(client, { runId, outcome: "error", reason }));
  }

  private async stopInTransaction(client: PoolClient, stop: { runId: string; outcome: string; reason: string }): Promise<Run> {
    const run = await settleRun(client, { ...stop, now: this.now() });

    await announceStop(this.eventsOn(client), run, await openVisitRows(client, stop.runId));

    return run;
  }

  async next(runId: string): Promise<Transition> {
    const { transition } = await this.walkWith(this.deps.pool, runId);

    return transition;
  }

  private async lineOf(connection: Queryable, runId: string): Promise<{ run: Run; line: LineBody }> {
    return lineOfRun({ definitions: this.definitions, runById: (id) => getWith(connection, id) }, runId);
  }

  private async walkWith(connection: Queryable, runId: string): Promise<{ run: Run; line: LineBody; transition: Transition }> {
    const { run, line } = await this.lineOf(connection, runId);
    const visits = await visitsWith(connection, runId);

    return { run, line, transition: await nextTransitionOf(this.definitions, { run, line, visits }) };
  }

  /** The node this event starts in this run's line, by its own start name or the default `node.<id>.start`; null when the event starts no node here. */
  async nodeStartedBy(runId: string, eventName: string): Promise<string | null> {
    const { line } = await this.lineOf(this.deps.pool, runId);

    return nodeStartedBy(line, eventName)?.id ?? null;
  }

  async settle(runId: string): Promise<Run> {
    const transition = await this.next(runId);
    const settle = settleInputFor(runId, transition, this.now());

    return withTransaction(this.deps.pool, async (client) => {
      const settled = await settleRun(client, settle);

      await announceSettled(this.eventsOn(client), settled);

      return settled;
    });
  }

  async openVisit(runId: string, nodeId: string, iteration: number, branch?: number): Promise<OpenVisitResult> {
    const { run, line } = await this.lineOf(this.deps.pool, runId);

    enforce(!run.finishedAt, `run "${runId}" is already finished`);
    await enforceNoOtherOpenVisit(this.deps.pool, runId, nodeId, iteration);

    return this.openNode({ run, line, nodeId, iteration, branch });
  }

  /** A start from outside the walk: the node's already-open visit if it has one (so a redelivered start opens nothing twice), otherwise its next iteration. A settled run is reopened, and a visit its settling left open was aborted, not opened by this start. */
  async openVisitByHand(runId: string, nodeId: string, requestedBy: string): Promise<OpenVisitResult> {
    const { run, line } = await this.lineOf(this.deps.pool, runId);

    enforceStartableByHand(line, nodeId);
    const { openVisit, highestIteration } = await nodeVisitCount(this.deps.pool, runId, nodeId);

    if (openVisit && !run.finishedAt) return { visit: openVisit, created: false };

    return this.openNode({ run, line, nodeId, iteration: highestIteration + 1, requestedBy }).catch((error: unknown) => refuseBesideOpenRun(this.deps.pool, run, error));
  }

  private async openNode(request: OpenRequest): Promise<OpenVisitResult> {
    const context = await this.openVisitResolver.resolve(request);

    return withTransaction(this.deps.pool, async (client) => {
      if (!request.requestedBy) await this.enforceNoOtherOpenVisitUnderLock(client, request);
      if (request.requestedBy) await clearTheWayByHand(client, { runId: request.run.id, requestedBy: request.requestedBy, now: this.now(), events: this.eventsOn(client), records: this.recordsOn(client) });
      const inserted = await insertVisit(client, { runId: request.run.id, context, openedAt: this.now() });

      if (!inserted.created) return inserted;
      const visit = await this.dispatchOpened(client, request.run.id, inserted.visit, context);

      return { visit, created: true };
    });
  }

  // The early check in openVisit keeps a stray start refused as VisitAlreadyOpen before the resolver can refuse it otherwise; only under the run lock is it race-free.
  private async enforceNoOtherOpenVisitUnderLock(client: PoolClient, request: OpenRequest): Promise<void> {
    await lockRun(client, request.run.id);
    await enforceNoOtherOpenVisit(client, request.run.id, request.nodeId, request.iteration);
  }

  private async dispatchOpened(client: PoolClient, runId: string, visit: Visit, context: OpenContext): Promise<Visit> {
    if (!context.stationHash) return this.reportInClient(client, visit.id, { outcome: "success" });

    const error = await unrunnableModelError(client, context, this.now());

    if (error) return this.reportInClient(client, visit.id, { outcome: "failed", error });

    if (context.dispatchTags.length > 0) {
      await this.eventsOn(client).enqueue({ name: "station_run.dispatch", payload: { visitId: visit.id }, tags: context.dispatchTags, runId });
    }

    return visit;
  }

  async report(visitId: string, report: Report, worker?: string): Promise<Visit> {
    return withTransaction(this.deps.pool, (client) => this.reportInClient(client, visitId, report, worker));
  }

  private recordsOn(client: PoolClient): RecordsStore {
    return new RecordsStore({ pool: this.deps.pool, connection: client });
  }

  private async reportInClient(client: PoolClient, visitId: string, report: Report, worker?: string): Promise<Visit> {
    const { visit, isFirst } = await writeReport(client, { visitId, report, worker, now: this.now() });

    if (!isFirst) return visit;

    await runReportEffects({
      events: this.eventsOn(client),
      records: this.recordsOn(client),
      now: this.now(),
      visit,
      report,
      runById: (id) => getWith(client, id),
    });
    await this.advance(client, visit.runId, { visitId: visit.id });

    return visit;
  }

  private async advance(client: PoolClient, runId: string, causedBy: { visitId: string }): Promise<void> {
    // Branches of a fan-out report at the same moment: one at a time, each sees the others' reports, so exactly one of them launches the join.
    await lockRun(client, runId);
    const { run, line, transition } = await this.walkWith(client, runId);

    await advanceRun({ events: this.eventsOn(client), settle: (input) => settleRun(client, input) }, { run, line, transition, now: this.now() }, causedBy);
  }

  async visits(runId: string, filter: VisitFilter = {}): Promise<Visit[]> {
    return visitsWith(this.deps.pool, runId, filter);
  }

  async hasOpenRun(lineId: string): Promise<boolean> {
    return lineHasOpenRun(this.deps.pool, lineId);
  }

  async hasOpenRunOfRepoLine(lineId: string, repo: string): Promise<boolean> {
    return repoLineHasOpenRun(this.deps.pool, lineId, repo);
  }

  async currentNode(runId: string): Promise<string | null> {
    return currentNodeOf(this.deps.pool, runId);
  }

  /** Every open visit whose deadline has passed, for a sweep to fail as a timeout. A human visit never has a deadline, so it never sweeps. */
  async overdueVisits(now: Date): Promise<Visit[]> {
    return overdueVisitRows(this.deps.pool, now);
  }

  async visitsGivenUp(): Promise<GivenUpVisit[]> {
    return givenUpVisitRows(this.deps.pool);
  }

  async extendDeadline(visitId: string, deadline: Date): Promise<void> {
    await extendVisitDeadline(this.deps.pool, visitId, deadline);
  }

  async metrics(now: Date): Promise<RunMetrics> {
    return runMetricsSnapshot(this.deps.pool, now);
  }

  async visit(visitId: string): Promise<Visit | null> {
    return visitWith(this.deps.pool, visitId);
  }

  async visitsByIds(visitIds: string[]): Promise<Visit[]> {
    return visitsByIdsWith(this.deps.pool, visitIds);
  }

  async openRunBySubject(repo: string | null, subjectKey: string): Promise<Run | null> {
    return openRunBySubject(this.deps.pool, repo, subjectKey);
  }
}
