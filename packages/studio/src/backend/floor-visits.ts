import { dirname, join } from "node:path";
import type { Item, RunView } from "@re-cinq/floor-contracts";
import { definitionHash } from "@re-cinq/floor-assembly-lines";
import { startItemsOf } from "../test-run/start-items.js";
import { readTestLine } from "./read-test-line.js";
import type { StudioContext } from "./requests.js";
import { startTestRun } from "./test-run-session.js";
import { SNAPSHOT_FOLDER } from "./test-run-snapshot.js";
import type { FloorVisit, FloorVisits } from "./floor-brief-route.js";
import type { StandInAnswer } from "../test-run/stand-in-report.js";
import type { TestRunSession } from "./test-run-session.js";

export type ReportFromWorker = (floorVisitId: string, answer: StandInAnswer, worker?: string) => Promise<void>;

export type StartFromVisit = (floorVisit: FloorVisit, lineId: string, startItems: Record<string, Item>) => Promise<RunView>;

export const workerStartOf =
  (context: StudioContext): StartFromVisit =>
  async ({ runFolder, permission }, lineId, startItems) => {
    const collectionDir = join(runFolder, SNAPSHOT_FOLDER);
    const entered = Object.fromEntries(Object.entries(startItems).map(([name, posted]) => [name, posted.ref]));
    const session = await startTestRun(context, { collectionDir, lineId, workspace: dirname(runFolder), entered, permission });
    const line = await readTestLine(collectionDir, lineId);

    context.testRuns.set(session.id, session);

    return { id: session.id, lineId, lineHash: definitionHash(line.body), repo: null, subjectKey: null, startItems: startItemsOf(line, entered).items, outcome: null, reason: null, createdAt: session.startedAt, finishedAt: null };
  };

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
