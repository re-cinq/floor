// What a run does after a visit reports, whatever holds the runs: walk the line, then launch the next node or settle the run.

import { abortTags } from "./abort-tags.js";
import { abortKey, enforce, endsRun, getNextTransition, requireNode, startEventName, type Transition } from "@re-cinq/floor-assembly-lines";
import type { DefinitionCatalog } from "./definitions.js";
import type { EventQueue } from "./events.js";
import { aboutRun } from "./run-args.js";
import type { SettleInput } from "./run-settling.js";
import { toNodeVisit } from "./rows.js";
import type { LineBody, Run, Visit } from "./types.js";
import { buildWalkGraph } from "./walk-graph.js";

export interface RunWalk {
  run: Run;
  line: LineBody;
  visits: Visit[];
}

export interface AdvancePorts {
  events: EventQueue;
  settle: (input: SettleInput) => Promise<Run>;
}

export async function nextTransitionOf(definitions: DefinitionCatalog, { run, line, visits }: RunWalk): Promise<Transition> {
  const graph = await buildWalkGraph(definitions, run.lineId, line);
  const fanOvers = new Map(line.nodes.flatMap((node) => (node.fanout ? [[node.id, node.fanout.over] as const] : [])));

  return getNextTransition(
    graph,
    visits.map((visit) => toNodeVisit(visit, fanOvers)),
  );
}

export function settleInputFor(runId: string, transition: Transition, now: Date): SettleInput {
  enforce(endsRun(transition), `run "${runId}" is not finished`);

  const outcome = transition.kind === "finish" ? "success" : transition.outcome;
  const reason = transition.kind === "halt" ? transition.reason : null;

  return { runId, outcome, reason, now };
}

/** `causedBy` names the visit whose report moved the walk: every event this enqueues carries it, so a reader can tell which visit raised what. */
export async function advanceRun(ports: AdvancePorts, step: { run: Run; line: LineBody; transition: Transition; now: Date }, causedBy: { visitId: string }): Promise<void> {
  const { run, line, transition } = step;
  const runId = run.id;

  if (run.finishedAt) return;

  if (transition.kind === "launch-many") {
    for (const branch of transition.branches) {
      await ports.events.enqueue({
        name: startEventName(requireNode(line, transition.nodeId)),
        payload: { runId, nodeId: transition.nodeId, iteration: transition.iteration, branch, causedBy },
        runId,
      });
    }

    return;
  }

  if (transition.kind === "launch") {
    await ports.events.enqueue({
      name: startEventName(requireNode(line, transition.nodeId)),
      payload: { runId, nodeId: transition.nodeId, iteration: transition.iteration, causedBy },
      runId,
    });

    return;
  }

  if (endsRun(transition)) {
    const settled = await ports.settle(settleInputFor(runId, transition, step.now));

    await announceSettled(ports.events, settled, causedBy);
  }
}

/** A visit with no report yet, and the tags of the workers it was dispatched to. */
export interface OpenVisit {
  visitId: string;
  dispatchTags: string[];
  /** Who last claimed the visit's dispatch; absent when nobody did. */
  claimedBy?: string | null;
}

/** A run stopped by hand: its queued starts and dispatches are dropped (KEPT_ON_STOP stays), each visit still open is told to let go, and the settling is announced. */
export async function announceStop(events: EventQueue, run: Run, openVisits: OpenVisit[]): Promise<void> {
  await events.dropQueued(run.id);

  for (const { visitId, dispatchTags, claimedBy } of openVisits) {
    await events.enqueue({ name: "station_run.abort", payload: { visitId }, dedupeKey: abortKey(visitId), tags: abortTags(dispatchTags, claimedBy), runId: run.id });
  }

  await announceSettled(events, run);
}

export async function announceSettled(events: EventQueue, run: Run, causedBy?: { visitId: string }): Promise<void> {
  await events.enqueue({ name: "internal.run.settled", payload: { ...aboutRun(run), ...(causedBy && { causedBy }) }, runId: run.id });
}
