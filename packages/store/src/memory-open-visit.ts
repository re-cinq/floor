// The open-visit decisions of the runs in memory, as pure functions: what insertVisit and its unique index decide in SQL.

import { randomUUID } from "node:crypto";
import { toJsonForm } from "./json-form.js";
import { enforceNoOtherOpenIteration, type OpenContext } from "./open-visit.js";
import type { Visit } from "./types.js";
import type { FloorEvent } from "./events.js";
import type { OpenVisit } from "./run-advance.js";

/** A visit as memory keeps it: with the tags it was dispatched to, which SQL keeps in the visit's input, so the abort reaches the same workers. */
export interface StoredVisit extends Visit {
  dispatchTags: string[];
}

/** What a caller sees of a stored visit: a copy without the dispatch tags, as SQL's toVisit leaves them out. */
export function visitOf(stored: StoredVisit): Visit {
  const visit: Partial<StoredVisit> = structuredClone(stored);

  delete visit.dispatchTags;

  return visit as Visit;
}

/** Mirrors the join in openVisitRows: the visit with whoever claimed its dispatch. */
export function toOpenVisit({ id, dispatchTags }: StoredVisit, runEvents: FloorEvent[]): OpenVisit {
  const dispatch = runEvents.find((event) => event.name === "station_run.dispatch" && (event.payload as { visitId?: string }).visitId === id);

  return { visitId: id, dispatchTags, claimedBy: dispatch?.claimedBy };
}

/** The visit this node already has for the opened iteration and branch, or undefined when it is new; refuses when another iteration is open. */
export function existingOrRefuse(runVisits: StoredVisit[], context: OpenContext): StoredVisit | undefined {
  const nodeVisits = runVisits.filter((candidate) => candidate.nodeId === context.nodeId);

  enforceNoOtherOpenIteration(nodeVisits.find((candidate) => candidate.report === null) ?? null, context);

  return nodeVisits.find((candidate) => candidate.iteration === context.iteration && candidate.branch === context.branch);
}

/** The visits of one run a read asks for: those of the station versions it names, and opened since the moment it names. */
export function visitsMatching(runVisits: StoredVisit[], filter: { stationHashes?: Set<string>; since?: Date }): Visit[] {
  const { stationHashes, since } = filter;

  return runVisits
    .filter((visit) => !stationHashes || (visit.stationHash !== null && stationHashes.has(visit.stationHash)))
    .filter((visit) => !since || visit.openedAt >= since)
    .map(visitOf);
}

/** Which open visits a start by hand closes: every one on a reopened run, only the human ones on an open run; the memory form of closeOpenVisits' SQL. */
export function isClosedByHand(visit: StoredVisit, closing: { reopened: boolean; humanStationHashes: Set<string> }): boolean {
  return visit.report === null && (closing.reopened || (visit.stationHash !== null && closing.humanStationHashes.has(visit.stationHash)));
}

/** An open visit whose deadline passed before the moment given: the memory form of overdueVisitRows' SQL. */
export function isOverdue(visit: StoredVisit, now: Date): boolean {
  return visit.report === null && visit.deadline !== null && visit.deadline < now;
}

/** An open visit first, else the latest: the SQL's `order by (report is null) desc, id desc`. */
export function currentNodeOfVisits(runVisits: StoredVisit[]): string | null {
  const newestFirstVisits = [...runVisits].reverse();
  const current = newestFirstVisits.find((visit) => visit.report === null) ?? newestFirstVisits.at(0);

  return current?.nodeId ?? null;
}

export function newVisit(runId: string, context: OpenContext, openedAt: Date): StoredVisit {
  return {
    id: randomUUID(),
    runId,
    nodeId: context.nodeId,
    iteration: context.iteration,
    stationHash: context.stationHash,
    agentDefinitionHash: context.agentDefinitionHash,
    brief: toJsonForm(context.brief),
    report: null,
    worker: null,
    requestedBy: context.requestedBy,
    branch: context.branch,
    deadline: context.deadline,
    openedAt,
    finishedAt: null,
    resumedFrom: context.resumedFrom,
    agentSettings: context.agentSettings,
    dispatchTags: context.dispatchTags,
  };
}
