import type { FloorVisits } from "./floor-brief-route.js";
import type { StandInAnswer } from "../test-run/stand-in-report.js";
import type { TestRunSession } from "./test-run-session.js";

export type ReportFromWorker = (floorVisitId: string, answer: StandInAnswer, worker?: string) => Promise<void>;

export const workerReportOf =
  (testRuns: ReadonlyMap<string, TestRunSession>): ReportFromWorker =>
  async (floorVisitId, answer, worker) => {
    const owner = [...testRuns.values()].find((session) => session.floorVisit(floorVisitId));

    await owner?.reportFromWorker(floorVisitId, answer, worker);
  };

export const floorVisitsOf = (testRuns: ReadonlyMap<string, TestRunSession>): FloorVisits => ({
  visitOf: (floorVisitId) => {
    for (const session of testRuns.values()) {
      const found = session.floorVisit(floorVisitId);

      if (found) return found;
    }

    return undefined;
  },
});
