import type { Request } from "../protocol.js";
import type { TestRunListing } from "../test-run/test-run-state.js";
import { pastTestRuns } from "./past-test-runs.js";
import type { Handler, StudioContext } from "./requests.js";

export type TestListRequest = Extract<Request, { type: "test.list" }>;

export const testListHandler: Handler<TestListRequest> = {
  type: "test.list",
  handle: testRunListings,
};

export async function testRunListings(context: StudioContext): Promise<TestRunListing[]> {
  const floor = [...context.floorRuns].map(([run, { state, startedAt }]): TestRunListing => {
    const { lineId, folder, status, ending } = state;

    return { run, line: lineId, folder, status, startedAt, ...(ending && { ending }) };
  });
  const floorFolders = new Set(floor.map(({ folder }) => folder));
  const past = (await pastTestRuns(context.collectionDir)).filter(({ folder }) => !floorFolders.has(folder));

  return [...floor, ...past].sort((first, second) => second.startedAt.localeCompare(first.startedAt));
}
