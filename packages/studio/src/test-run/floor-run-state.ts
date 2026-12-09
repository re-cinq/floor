// The floor's view of a run, its bag and its visits, as the TestRunState Studio's page reads.
import { join } from "node:path";
import { enforce } from "@re-cinq/floor-assembly-lines";
import type { CostedVisit } from "@re-cinq/floor-client";
import type { FloorEventView, Item, RunView, VisitCost } from "@re-cinq/floor-contracts";
import { visitFolderName } from "./folder-names.js";
import { entriesOfBag } from "./run-bag.js";
import { isWaiting, waitingActionsOf } from "./stand-in-actions.js";
import { nodeAt, type TestLine } from "./test-line.js";
import type { BagEntry, TestRunEnding, TestRunState } from "./test-run-state.js";
import type { Dispatch, VisitState } from "./test-visit.js";
import { visitKindOf } from "./visit-kind.js";

interface FloorRun {
  run: RunView;
  bag: Record<string, Item>;
  visits: CostedVisit[];
  line: TestLine;
  folder: string;
  copied?: VisitState[];
}

const ENDING_OUTCOMES = new Map<string, TestRunEnding["outcome"]>([
  ["success", "finished"],
  ["iteration_max", "iteration_max"],
  ["error", "error"],
  ["failed", "failed"],
  ["cancelled", "cancelled"],
]);

/** What a run reads as between its start and the floor's first frame. */
export function startingFloorRunState({ line, folder }: Pick<FloorRun, "line" | "folder">): TestRunState {
  return { folder, lineId: line.id, status: "running", visits: [], actions: {} };
}

export function floorRunStateOf({ run, bag, visits: views, line, folder, copied = [] }: FloorRun): TestRunState & { bag: BagEntry[] } {
  const visits = views.map((view, position) => ({
    ...visitStateOf(line, folder, view),
    label: visitFolderName(copied.length + position + 1, view.nodeId, view.iteration + copied.filter(({ nodeId }) => nodeId === view.nodeId).length),
  }));
  const { outcome, reason } = run;

  return {
    folder,
    lineId: run.lineId,
    status: statusOf(outcome, visits),
    ...(outcome === null ? {} : { ending: endingOf(outcome, reason) }),
    visits,
    actions: outcome === null ? waitingActionsOf(line, visits) : {},
    bag: entriesOfBag(bag),
  };
}

function statusOf(outcome: string | null, visits: VisitState[]): TestRunState["status"] {
  if (outcome !== null) {
    return "settled";
  }

  return visits.some(isWaiting) ? "waiting" : "running";
}

function endingOf(outcome: string, reason: string | null): TestRunEnding {
  const ending = ENDING_OUTCOMES.get(outcome);
  enforce(ending, `the run settled with the outcome ${outcome}, which Studio does not know`);

  return { outcome: ending, ...(reason === null ? {} : { reason }) };
}

/** What the floor's station_run.dispatch event says about its visit's wait on the queue. */
export function dispatchOf(event: FloorEventView): Dispatch {
  const tag = event.tags.find((candidate) => candidate.startsWith("station:")) ?? event.tags[0];

  return {
    tag,
    ...(event.claimedBy === null ? {} : { claimedBy: event.claimedBy }),
    ...(event.claimedAt === null ? {} : { claimedAt: event.claimedAt }),
    ...(event.deadAt === null || event.lastError === null ? {} : { gaveUp: event.lastError }),
  };
}

function visitStateOf(line: TestLine, runFolder: string, visit: CostedVisit): VisitState {
  const kind = visitKindOf(line, visit.nodeId);

  return {
    id: visit.id,
    floorVisitId: visit.id,
    nodeId: visit.nodeId,
    iteration: visit.iteration,
    station: nodeAt(line, visit.nodeId).station ?? null,
    kind,
    ...(kind === "agent" ? { folder: join(runFolder, visit.id) } : {}),
    needs: visit.brief.needs,
    report: visit.report,
    openedAt: visit.openedAt,
    ...(visit.worker === null ? {} : { answeredBy: { worker: visit.worker } }),
    ...(visit.finishedAt === null ? {} : { reportedAt: visit.finishedAt }),
    ...costStateOf(visit.cost),
  };
}

function costStateOf(cost: VisitCost | null): Pick<VisitState, "costUsd" | "agentDurationMs"> {
  const costUsd = cost?.costUsd;
  const agentDurationMs = cost?.durationMs;

  return {
    ...(typeof costUsd === "number" ? { costUsd } : {}),
    ...(typeof agentDurationMs === "number" ? { agentDurationMs } : {}),
  };
}
