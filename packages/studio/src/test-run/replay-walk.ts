// Replaying a past run from a visit: the line on disk must still launch every visit before it.
import { nextTransitionOf } from "./next-transition.js";
import type { TestLine } from "./test-line.js";
import type { TestVisit as BaseVisit, VisitState } from "./test-visit.js";

type TestVisit = BaseVisit & Pick<VisitState, "label">;

const nameOf = (visit: TestVisit): string => visit.label ?? visit.id;

export function replayRefusalOf(line: TestLine, visits: readonly TestVisit[], from: number): string | undefined {
  const replayed = visits.slice(0, from + 1);

  return replayed.map((visit, step) => refusalAt(line, replayed, step)).find((refusal) => refusal !== undefined);
}

function refusalAt(line: TestLine, replayed: readonly TestVisit[], step: number): string | undefined {
  const past = replayed.slice(0, step);
  const previous = past.at(-1);

  return previous?.report === null ? neverReportedRefusal(previous, replayed[step]) : walkRefusalAt(line, past, replayed[step]);
}

function neverReportedRefusal(previous: TestVisit, visit: TestVisit): string {
  return `${nameOf(previous)} never reported, so the run cannot go on from ${nameOf(visit)}`;
}

function walkRefusalAt(line: TestLine, past: readonly TestVisit[], visit: TestVisit): string | undefined {
  const next = nextTransitionOf({ line, startItems: {}, visits: past });
  const isLaunched = next.kind === "launch" && next.nodeId === visit.nodeId && next.iteration === visit.iteration;

  return isLaunched ? undefined : `the line on disk no longer ${breakOf(past, visit)}`;
}

function breakOf(past: readonly TestVisit[], visit: TestVisit): string {
  const previous = past.at(-1);

  return previous
    ? `sends ${nameOf(previous)}'s ${previous.report?.outcome} to ${visit.nodeId}`
    : `starts at ${visit.nodeId}`;
}
