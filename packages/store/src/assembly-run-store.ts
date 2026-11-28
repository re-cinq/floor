// The one object through which a run's state is read and changed. See docs/assembly_run_storage.md, "The store", and README.md.

import type { Pool, PoolClient } from "pg";
import { DefinitionsStore } from "./definitions.js";
import { unrunnableModelError } from "./clusters.js";
import { EventStore } from "./events.js";
import { buildWalkGraph } from "./walk-graph.js";
import { foldBag } from "./bag.js";
import { enforceStartArgs } from "./start-args.js";
import { aboutRun } from "./run-args.js";
import { clearTheWayByHand, refuseBesideOpenRun } from "./reopen-run.js";
import { deriveSubjectKey, foldLineFiles } from "./resolve.js";
import { Refusal, VisitAlreadyOpen, endsRun, enforce, getNextTransition, isTerminalNode, nodeStartedBy, requireNode, startEventName, type Transition } from "@re-cinq/floor-assembly-lines";
import { CREDIT_PAUSE_MS, isProviderOutOfCredit } from "./provider-credit.js";
import { OpenVisitResolver, type OpenContext, type OpenRequest } from "./open-visit.js";
import { enforceFilesExist, lineToStart } from "./start-line.js";
import { encodeRunCursor } from "./run-cursor.js";
import { getWith, toNodeVisit, toRun, toVisit, visitsWith, withTransaction, type ListedRunRow, type Queryable, type VisitFilter } from "./rows.js";
import {
  claimedDispatchTags,
  currentNodeOf,
  deferPendingAgentDispatches,
  insertRun,
  insertVisit,
  listQuery,
  lockRun,
  nodeVisitCount,
  openRunBySubject,
  openVisitRows,
  pricedCallExists,
  overdueVisitRows,
  runStartOf,
  settleRun,
  writeReport,
} from "./sql.js";
import { runMetricsSnapshot, type RunMetrics } from "./metrics-sql.js";
import type { Item, LineBody, LineNode, Report, Run, Visit } from "./types.js";
import type { Page, PageOf, RunFilter, RunStart, StartResult, StartRunInput } from "./run-shapes.js";

export interface OpenVisitResult {
  visit: Visit;
  created: boolean;
}

export interface AssemblyRunStoreDeps {
  pool: Pool;
  now?: () => Date;
}

export class AssemblyRunStore {
  private readonly definitions: DefinitionsStore;
  private readonly openVisitResolver: OpenVisitResolver;

  constructor(private readonly deps: AssemblyRunStoreDeps) {
    this.definitions = new DefinitionsStore({ connection: deps.pool });
    this.openVisitResolver = new OpenVisitResolver({
      pool: deps.pool,
      definitions: this.definitions,
      now: this.now.bind(this),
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
    const line = await lineToStart(this.definitions, input);

    enforceStartArgs(line.body.args, input);
    const entry = requireNode(line.body, input.entry ?? line.body.entry);

    enforce(entry.id === line.body.entry || !isTerminalNode(line.body, entry.id), `line "${input.lineId}": node "${entry.id}" ends a run, so a run cannot start there`);
    await enforceFilesExist(this.deps.pool, line.body.files);
    const startItems = foldLineFiles(line.body.files, input.startItems);
    const subjectKey = deriveSubjectKey(line.body, startItems);

    return withTransaction(this.deps.pool, (client) =>
      this.startInTransaction(client, { input: { ...input, startItems }, lineHash: line.hash, entry, subjectKey }),
    );
  }

  private async startInTransaction(client: PoolClient, prepared: PreparedStart): Promise<StartResult> {
    const inserted = await insertRun(client, prepared.input, prepared.lineHash, prepared.subjectKey);

    if (inserted) {
      await this.announceStart(client, inserted, prepared.entry);

      return { run: inserted, joined: false };
    }

    const existing = await openRunBySubject(client, prepared.input.repo, prepared.subjectKey!);

    return { run: existing!, joined: true };
  }

  private async announceStart(client: PoolClient, run: Run, entry: LineNode): Promise<void> {
    const events = this.eventsOn(client);

    await events.enqueue({ name: "internal.run.started", payload: aboutRun(run), runId: run.id });
    await events.enqueue({ name: startEventName(entry), payload: { runId: run.id, nodeId: entry.id, iteration: 1 }, runId: run.id });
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
    const events = this.eventsOn(client);

    await events.dropQueued(stop.runId);
    await this.abortOpenVisits(client, events, stop.runId);
    await events.enqueue({ name: "internal.run.settled", payload: aboutRun(run), runId: run.id });

    return run;
  }

  private async abortOpenVisits(client: PoolClient, events: EventStore, runId: string): Promise<void> {
    const openVisits = await openVisitRows(client, runId);

    for (const visit of openVisits) {
      await events.enqueue({
        name: "station_run.abort",
        payload: { visitId: visit.stationRunId },
        dedupeKey: `station_run.abort:${visit.stationRunId}`,
        tags: visit.dispatchTags,
        runId,
      });
    }
  }

  async bag(runId: string): Promise<Record<string, Item>> {
    const run = await this.get(runId);

    enforce(run, `no run "${runId}"`);

    return this.bagOf(run);
  }

  async bagOf(run: Run): Promise<Record<string, Item>> {
    return foldBag(this.definitions, run.startItems, await this.visits(run.id));
  }

  async next(runId: string): Promise<Transition> {
    const { transition } = await this.walkWith(this.deps.pool, runId);

    return transition;
  }

  private async lineOf(connection: Queryable, runId: string): Promise<{ run: Run; line: LineBody }> {
    const run = await getWith(connection, runId);

    enforce(run, `no run "${runId}"`);
    const line = await this.definitions.byHash<LineBody>("line", run.lineId, run.lineHash);

    enforce(line, `line "${run.lineId}"@${run.lineHash} is gone`);

    return { run, line: line.body };
  }

  private async walkWith(connection: Queryable, runId: string): Promise<{ run: Run; line: LineBody; transition: Transition }> {
    const { run, line } = await this.lineOf(connection, runId);
    const graph = await buildWalkGraph(this.definitions, run.lineId, line);
    const fanOvers = new Map(line.nodes.flatMap((node) => (node.fanout ? [[node.id, node.fanout.over] as const] : [])));
    const visits = (await visitsWith(connection, runId)).map((visit) => toNodeVisit(visit, fanOvers));

    return { run, line, transition: getNextTransition(graph, visits) };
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

      await this.eventsOn(client).enqueue({ name: "internal.run.settled", payload: aboutRun(settled), runId });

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
    const [{ run, line }, { openVisit, highestIteration }] = await Promise.all([this.lineOf(this.deps.pool, runId), nodeVisitCount(this.deps.pool, runId, nodeId)]);

    if (openVisit && !run.finishedAt) return { visit: openVisit, created: false };

    return this.openNode({ run, line, nodeId, iteration: highestIteration + 1, requestedBy }).catch((error: unknown) => refuseBesideOpenRun(this.deps.pool, run, error));
  }

  private async openNode(request: OpenRequest): Promise<OpenVisitResult> {
    const context = await this.openVisitResolver.resolve(request);

    return withTransaction(this.deps.pool, async (client) => {
      if (!request.requestedBy) await this.enforceNoOtherOpenVisitUnderLock(client, request);
      if (request.requestedBy) await clearTheWayByHand(client, { runId: request.run.id, requestedBy: request.requestedBy, now: this.now(), events: this.eventsOn(client) });
      const inserted = await insertVisit(client, request.run.id, context);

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

  private async reportInClient(client: PoolClient, visitId: string, report: Report, worker?: string): Promise<Visit> {
    const visit = await writeReport(client, { visitId, report, worker, now: this.now() });

    await this.releaseWorker(client, visit);
    await this.noteMissingCost(client, visit);
    await this.pauseAgentDispatchesWhenOutOfCredit(client, visit, report);
    await this.advance(client, visit.runId, { visitId: visit.id });

    return visit;
  }

  // docs/assembly_run_storage.md, "Dispatch": a provider out of credit fails every visit at once, so the queue waits. The gate is the rows' own not_before, which a restart keeps.
  private async pauseAgentDispatchesWhenOutOfCredit(client: PoolClient, visit: Visit, report: Report): Promise<void> {
    if (!visit.agentDefinitionHash || !isProviderOutOfCredit(report)) return;

    await deferPendingAgentDispatches(client, new Date(this.now().getTime() + CREDIT_PAUSE_MS));
  }

  // docs/assembly_run_storage.md, "Costs": an agent visit that ends with nothing priced is an anomaly, never a failure of the visit. Deduplicated, so a replayed report raises it once.
  private async noteMissingCost(client: PoolClient, visit: Visit): Promise<void> {
    if (!visit.agentDefinitionHash) return;
    if (await pricedCallExists(client, visit.id)) return;

    await this.eventsOn(client).enqueue({
      name: "internal.cost.missing",
      payload: { visitId: visit.id, nodeId: visit.nodeId },
      dedupeKey: `internal.cost.missing:${visit.id}`,
      runId: visit.runId,
    });
  }

  // A worker that claimed the dispatch holds something for this visit (a pod, a secret); the visit being done, it is told to let go. Deduplicated, so a replayed report tells it once.
  private async releaseWorker(client: PoolClient, visit: Visit): Promise<void> {
    const tags = await claimedDispatchTags(client, visit.id);

    if (!tags) return;

    await this.eventsOn(client).enqueue({
      name: "station_run.abort",
      payload: { visitId: visit.id },
      dedupeKey: `station_run.abort:${visit.id}`,
      tags,
      runId: visit.runId,
    });
  }

  /** `causedBy` names the visit whose report moved the walk: every event this enqueues carries it, so a reader can tell which visit raised what. */
  private async advance(client: PoolClient, runId: string, causedBy: { visitId: string }): Promise<void> {
    // Branches of a fan-out report at the same moment: one at a time, each sees the others' reports, so exactly one of them launches the join.
    await lockRun(client, runId);
    const { run, line, transition } = await this.walkWith(client, runId);
    const events = this.eventsOn(client);

    if (run.finishedAt) return;

    if (transition.kind === "launch-many") {
      for (const branch of transition.branches) {
        await events.enqueue({
          name: startEventName(requireNode(line, transition.nodeId)),
          payload: { runId, nodeId: transition.nodeId, iteration: transition.iteration, branch, causedBy },
          runId,
        });
      }

      return;
    }

    if (transition.kind === "launch") {
      await events.enqueue({
        name: startEventName(requireNode(line, transition.nodeId)),
        payload: { runId, nodeId: transition.nodeId, iteration: transition.iteration, causedBy },
        runId,
      });

      return;
    }

    if (endsRun(transition)) {
      const settle = settleInputFor(runId, transition, this.now());

      const settled = await settleRun(client, settle);

      await events.enqueue({ name: "internal.run.settled", payload: { ...aboutRun(settled), causedBy }, runId });
    }
  }

  async visits(runId: string, filter: VisitFilter = {}): Promise<Visit[]> {
    return visitsWith(this.deps.pool, runId, filter);
  }

  async currentNode(runId: string): Promise<string | null> {
    return currentNodeOf(this.deps.pool, runId);
  }

  /** Every open visit whose deadline has passed, for a sweep to fail as a timeout. A human visit never has a deadline, so it never sweeps. */
  async overdueVisits(now: Date): Promise<Visit[]> {
    return overdueVisitRows(this.deps.pool, now);
  }

  async metrics(now: Date): Promise<RunMetrics> {
    return runMetricsSnapshot(this.deps.pool, now);
  }

  async visit(visitId: string): Promise<Visit | null> {
    const { rows } = await this.deps.pool.query(`select * from station_runs where station_run_id = $1`, [visitId]);

    return rows[0] ? toVisit(rows[0]) : null;
  }
}

interface PreparedStart {
  input: StartRunInput;
  lineHash: string;
  entry: LineNode;
  subjectKey: string | null;
}

function settleInputFor(runId: string, transition: Transition, now: Date): { runId: string; outcome: string; reason: string | null; now: Date } {
  if (!endsRun(transition)) {
    throw new Refusal(`run "${runId}" is not finished`);
  }

  const outcome = transition.kind === "finish" ? "success" : transition.outcome;
  const reason = transition.kind === "halt" ? transition.reason : null;

  return { runId, outcome, reason, now };
}

async function enforceNoOtherOpenVisit(connection: Queryable, runId: string, nodeId: string, iteration: number): Promise<void> {
  const { openVisit } = await nodeVisitCount(connection, runId, nodeId);

  if (openVisit && openVisit.iteration !== iteration) throw new VisitAlreadyOpen(`node "${nodeId}" already has an open visit, iteration ${openVisit.iteration}`);
}
