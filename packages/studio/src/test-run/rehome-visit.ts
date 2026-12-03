// Pure: a copied visit whose file refs point into the new run folder instead of the old one.
import { sep } from "node:path";
import type { VisitState } from "./test-visit.js";

export function rehomedVisitOf(visit: VisitState, from: string, to: string): VisitState {
  const rehome = (path: string): string => (path.startsWith(from + sep) ? to + path.slice(from.length) : path);
  const rehomed = (refs: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(refs).map(([name, path]) => [name, rehome(path)]));
  const { report } = visit;

  return {
    ...visit,
    needs: rehomed(visit.needs),
    report: report && { ...report, produced: report.produced && rehomed(report.produced) },
  };
}
