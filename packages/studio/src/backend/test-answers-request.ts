import type { Request } from "../protocol.js";
import { earlierAnswersOf, type EarlierAnswer } from "../test-run/earlier-answers.js";
import { visitFilesIn } from "./past-test-run-state.js";
import type { Handler } from "./requests.js";
import { testRunListings } from "./test-list-requests.js";

export type TestAnswersRequest = Extract<Request, { type: "test.answers" }>;

export const testAnswersHandler: Handler<TestAnswersRequest> = {
  type: "test.answers",
  handle: async (context, { line, node }): Promise<EarlierAnswer[]> => {
    const listings = (await testRunListings(context)).filter((listing) => listing.line === line);
    const runs = await Promise.all(
      listings.map(async ({ run, folder }) => ({ run, folder, records: Object.values((await visitFilesIn(folder)).records) })),
    );

    return earlierAnswersOf(runs, node);
  },
};
