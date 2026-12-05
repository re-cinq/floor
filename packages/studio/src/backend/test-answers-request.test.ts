import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { contextOver } from "./agent-run.fixtures.js";
import { answerFrame } from "./requests.js";
import { startedFolderOf, startReviewLoop, withRememberedSetup, type TestRunSetup } from "./test-run-session.fixtures.js";
import type { VisitRecord } from "../test-run/visit-record.js";

afterEach(() => vi.unstubAllEnvs());

const ASK_PREPARE = { id: "a1", type: "test.answers", line: "review-loop", node: "prepare" };

function visitRecord(id: string, fields: Partial<VisitRecord>): VisitRecord {
  return {
    id,
    node: "prepare",
    station: "preparer",
    iteration: 1,
    mode: "worker",
    openedAt: "2026-12-05T10:00:00.000Z",
    reportedAt: "2026-12-05T10:00:05.000Z",
    durationMs: 5000,
    outcome: "success",
    ...fields,
  };
}

function placeVisit(folder: string, record: VisitRecord): void {
  const visitFolder = join(folder, "visits", record.id);

  mkdirSync(visitFolder, { recursive: true });
  writeFileSync(join(visitFolder, "visit.json"), JSON.stringify(record));
}

function askAfterRestart({ collectionDir, context }: Pick<TestRunSetup, "collectionDir" | "context">, request: object = ASK_PREPARE) {
  return answerFrame(JSON.stringify(request), contextOver(collectionDir, context.runEnv).context);
}

async function startedRuns(setup: TestRunSetup): Promise<[string, string]> {
  const first = startedFolderOf(await startReviewLoop(setup.workspace, setup.context));
  const otherWorkspace = join(setup.workspace, "..", "other-workspace");

  mkdirSync(otherWorkspace);

  return [first, startedFolderOf(await startReviewLoop(otherWorkspace, setup.context))];
}

describe("test.answers", () => {
  it("answers [] for a line with no runs", async () => {
    await withRememberedSetup(async ({ context }) => {
      expect(await answerFrame(JSON.stringify(ASK_PREPARE), context)).toEqual({ id: "a1", type: "result", result: [] });
    });
  });

  it.each([
    { state: "is garbled", breakVisitFile: (visitFile: string) => writeFileSync(visitFile, "{not json") },
    { state: "is missing", breakVisitFile: (visitFile: string) => rmSync(visitFile) },
  ])("skips the run whose prepare visit.json $state and lists another run's prepare visit", async ({ breakVisitFile }) => {
    await withRememberedSetup(async (setup) => {
      const [broken, intact] = await startedRuns(setup);

      placeVisit(broken, visitRecord("001-prepare-1", {}));
      breakVisitFile(join(broken, "visits", "001-prepare-1", "visit.json"));
      placeVisit(intact, visitRecord("001-prepare-1", { produced: { review_mode: "whole_diff" } }));

      expect(await askAfterRestart(setup)).toEqual({
        id: "a1",
        type: "result",
        result: [{ run: intact, folder: intact, visit: "001-prepare-1", iteration: 1, reportedAt: "2026-12-05T10:00:05.000Z", outcome: "success", produced: { review_mode: "whole_diff" } }],
      });
    });
  });

  it("answers the successful prepare visits of both past runs newest first, leaving out the review and the failed prepare visit", async () => {
    await withRememberedSetup(async (setup) => {
      const [older, newer] = await startedRuns(setup);

      placeVisit(older, visitRecord("001-prepare-1", { reportedAt: "2026-12-05T10:00:05.000Z", produced: { review_mode: "whole_diff" } }));
      placeVisit(older, visitRecord("002-review-1", { node: "review", outcome: "approved" }));
      placeVisit(newer, visitRecord("001-prepare-1", { reportedAt: "2026-12-05T11:00:05.000Z", outcome: "failure", error: "no diff" }));
      placeVisit(newer, visitRecord("002-prepare-2", { iteration: 2, reportedAt: "2026-12-05T11:05:00.000Z", produced: {} }));

      expect(await askAfterRestart(setup)).toEqual({
        id: "a1",
        type: "result",
        result: [
          { run: newer, folder: newer, visit: "002-prepare-2", iteration: 2, reportedAt: "2026-12-05T11:05:00.000Z", outcome: "success", produced: {} },
          { run: older, folder: older, visit: "001-prepare-1", iteration: 1, reportedAt: "2026-12-05T10:00:05.000Z", outcome: "success", produced: { review_mode: "whole_diff" } },
        ],
      });
    });
  });

  it("lists the reported write visit of a live run", async () => {
    await withRememberedSetup(async ({ context, workspace }) => {
      const folder = startedFolderOf(await startReviewLoop(workspace, context));

      expect(await answerFrame(JSON.stringify({ ...ASK_PREPARE, node: "write" }), context)).toMatchObject({
        id: "a1",
        type: "result",
        result: [{ run: expect.any(String), folder, visit: "001-write-1", iteration: 1, outcome: "success", produced: { draft: join(folder, "visits", "001-write-1", "outputs", "draft.md") } }],
      });
    });
  });

  it("answers [] for another line while review-loop has a reported write visit", async () => {
    await withRememberedSetup(async ({ context, workspace }) => {
      await startReviewLoop(workspace, context);

      expect(await answerFrame(JSON.stringify({ ...ASK_PREPARE, line: "other-line", node: "write" }), context)).toEqual({ id: "a1", type: "result", result: [] });
    });
  });
});
