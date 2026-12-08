import type { Request } from "../protocol.js";
import type { TestRunListing } from "../test-run/test-run-state.js";
import { pastTestRuns } from "./past-test-runs.js";
import type { Handler, StudioContext } from "./requests.js";
import type { TestRunSession } from "./test-run-session.js";

export type TestListRequest = Extract<Request, { type: "test.list" }>;

export function listingOf({ id, startedAt, state }: TestRunSession): TestRunListing {
  const { lineId, folder, status, ending } = state();

  return { run: id, line: lineId, folder, status, startedAt, ...(ending && { ending }) };
}

export const testListHandler: Handler<TestListRequest> = {
  type: "test.list",
  handle: testRunListings,
};

export async function testRunListings(context: StudioContext): Promise<TestRunListing[]> {
  const live = [...context.testRuns.values()].map(listingOf);
  const floor = [...context.floorRuns].map(([run, { state, startedAt }]): TestRunListing => {
    const { lineId, folder, status, ending } = state;

    return { run, line: lineId, folder, status, startedAt, ...(ending && { ending }) };
  });
  const liveFolders = new Set([...live, ...floor].map(({ folder }) => folder));
  const past = (await pastTestRuns(context.collectionDir)).filter(({ folder }) => !liveFolders.has(folder));

  return [...live, ...floor, ...past].sort((first, second) => second.startedAt.localeCompare(first.startedAt));
}
