// Pure: a copied visit whose file refs point into the new run folder instead of the old one.
import { sep } from "node:path";
import type { VisitState } from "./test-visit.js";

export function rehomedVisitOf(visit: VisitState, from: string, to: string): VisitState {
  const { report } = visit;

  return {
    ...visit,
    needs: rehomedRefs(visit.needs, from, to),
    report: report && { ...report, produced: report.produced && rehomedRefs(report.produced, from, to) },
  };
}

function rehomedRefs(refs: Record<string, string>, from: string, to: string): Record<string, string> {
  return Object.fromEntries(Object.entries(refs).map(([name, path]) => [name, rehomedPath(path, from, to)]));
}

function rehomedPath(path: string, from: string, to: string): string {
  return path.startsWith(from + sep) ? to + path.slice(from.length) : path;
}
