import { enforce } from "@re-cinq/floor-assembly-lines";
import type { Request } from "../protocol.js";
import { earlierAnswersOf, type EarlierAnswer } from "../test-run/earlier-answers.js";
import type { TestRunState } from "../test-run/test-run-state.js";
import { visitRecordsIn } from "./past-test-run-state.js";
import type { Handler } from "./requests.js";
import { testRunListings } from "./test-list-requests.js";

export type TestAnswersRequest = Extract<Request, { type: "test.answers" }>;

export const testAnswersHandler: Handler<TestAnswersRequest> = {
  type: "test.answers",
  handle: async (context, { line, node }): Promise<EarlierAnswer[]> => {
    const listings = (await testRunListings(context)).filter((listing) => listing.line === line && !context.floorRuns.has(listing.run));
    const runs = await Promise.all(
      listings.map(async ({ run, folder }) => ({ run, folder, records: await visitRecordsIn(folder) })),
    );
    const floorRuns = [...context.floorRuns]
      .filter(([, { state }]) => state.lineId === line)
      .map(([run, { state }]) => ({ run, folder: state.folder, records: reportedVisitRecords(state) }));

    return earlierAnswersOf([...runs, ...floorRuns], node);
  },
};

/** Visits are the truth: a floor run's answers are the reports its followed state holds, the first one of each visit. */
function reportedVisitRecords({ visits }: TestRunState) {
  return visits.flatMap(({ id, nodeId, iteration, reportedAt, report }) => {
    if (report === null) return [];
    enforce(reportedAt, `visit ${id} reported with no time`);

    return [{ id, node: nodeId, iteration, reportedAt, ...report }];
  });
}
