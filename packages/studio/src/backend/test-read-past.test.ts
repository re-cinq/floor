import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BagEntry } from "../test-run/test-run-state.js";
import { answerFrame } from "./requests.js";
import { SNAPSHOT_FOLDER } from "./test-run-snapshot.js";
import { TIMELINE_FILE } from "./test-run-timeline.js";
import { SERVICE_LINE_COLLECTION } from "./test-run.fixtures.js";
import { settledReviewLoopRun, stoppedReviewLoopRun, stoppedServiceLineRun, withPastRunSetup, type PastRunSetup } from "./past-run.fixtures.js";

afterEach(() => vi.unstubAllEnvs());

interface Answer {
  result?: { folder: string; permission?: string; lineId: string; status: string; ending?: { outcome: string }; actions: unknown; visits: { id: string; needs?: Record<string, string>; report?: { outcome: string }; dispatch?: { tag: string } }[]; bag?: BagEntry[] };
}

interface RunPaths {
  workspace: string;
  foreignFolder: string;
}

const readAnswer = async (run: string, { context }: Pick<PastRunSetup, "context">): Promise<Answer> =>
  (await answerFrame(JSON.stringify({ id: "r1", type: "test.read", run }), context)) as Answer;

const withPastRunRead = async (
  spoil: (folder: string) => void,
  body: (past: { folder: string; result: Answer["result"] }) => void,
  leaveRun: typeof stoppedReviewLoopRun = stoppedReviewLoopRun,
): Promise<void> =>
  withPastRunSetup(async (setup) => {
    const folder = await leaveRun(setup);
    spoil(folder);

    const { result } = await readAnswer(folder, setup);

    body({ folder, result });
  });

const keepAsIs = (): void => undefined;

const stripPermissionFromRunJson = (folder: string): void => {
  const summaryPath = join(folder, "run.json");
  const summary: Record<string, unknown> = JSON.parse(readFileSync(summaryPath, "utf8"));

  delete summary.permission;
  writeFileSync(summaryPath, JSON.stringify(summary));
};

describe("test.read of a past run", () => {
  it("answers review-loop's stopped state with 001-write-1 success and 002-review-1 unreported", async () => {
    await withPastRunRead(keepAsIs, ({ folder, result }) => {
      expect({
        folder: result?.folder,
        lineId: result?.lineId,
        status: result?.status,
        actions: result?.actions,
        visits: result?.visits.map(({ id, report }) => [id, report?.outcome ?? null]),
      }).toEqual({
        folder,
        lineId: "review-loop",
        status: "stopped",
        actions: {},
        visits: [
          ["001-write-1", "success"],
          ["002-review-1", null],
        ],
      });
    });
  });

  it("answers permission bypass for a settled review-loop run started with bypass", async () => {
    await withPastRunSetup(async (setup) => {
      const folder = await settledReviewLoopRun(setup, { permission: "bypass" });

      const { result } = await readAnswer(folder, setup);

      expect(result?.permission).toBe("bypass");
    });
  });

  it("answers no permission for a run whose run.json has none", async () => {
    await withPastRunRead(stripPermissionFromRunJson, ({ result }) => {
      expect(result && "permission" in result).toBe(false);
    });
  });

  it("answers 001-write-1 unreported when its visit.json is not JSON", async () => {
    await withPastRunRead(
      (folder) => writeFileSync(join(folder, "visits", "001-write-1", "visit.json"), '{"id":"001-wr'),
      ({ result }) => {
        expect(result?.visits.map(({ id, report }) => [id, report?.outcome ?? null])).toEqual([
          ["001-write-1", null],
          ["002-review-1", null],
        ]);
      },
    );
  });

  it("answers review-loop's visits when timeline.jsonl ends in a half-written line", async () => {
    await withPastRunRead(
      (folder) => appendFileSync(join(folder, TIMELINE_FILE), '{"at":"2026-11-27T14:13'),
      ({ result }) => {
        expect(result?.visits.map(({ id, report }) => [id, report?.outcome ?? null])).toEqual([
          ["001-write-1", "success"],
          ["002-review-1", null],
        ]);
      },
    );
  });

  it("answers review-loop's past bag with topic from the start and draft by 001-write-1", async () => {
    await withPastRunRead(keepAsIs, ({ folder, result }) => {
      expect(result?.bag).toEqual([
        { name: "topic", kind: "value", ref: "tides", by: "start" },
        { name: "draft", kind: "file", ref: join(folder, "visits", "001-write-1", "outputs", "draft.md"), by: "001-write-1" },
      ]);
    });
  });

  it("answers review-loop's past state without a bag when its definitions folder is gone", async () => {
    await withPastRunRead(
      (folder) => rmSync(join(folder, SNAPSHOT_FOLDER), { recursive: true, force: true }),
      ({ result }) => {
        expect({ status: result?.status, visits: result?.visits.length, hasBag: result !== undefined && "bag" in result }).toEqual({
          status: "stopped",
          visits: 2,
          hasBag: false,
        });
      },
    );
  });

  it("answers review-loop's settled state with its finished ending", async () => {
    await withPastRunRead(
      keepAsIs,
      ({ folder, result }) => {
        expect(result).toMatchObject({ folder, lineId: "review-loop", status: "settled", ending: { outcome: "finished" } });
      },
      settledReviewLoopRun,
    );
  });

  it("answers 002-review-1 of review-loop's past run with the needs draft from its inputs.json", async () => {
    await withPastRunRead(keepAsIs, ({ folder, result }) => {
      const draftPath = join(folder, "visits", "001-write-1", "outputs", "draft.md");

      expect(result?.visits.find(({ id }) => id === "002-review-1")).toMatchObject({ needs: { draft: draftPath } });
    });
  });

  it.each([
    { label: "not JSON", spoil: (inputsPath: string) => writeFileSync(inputsPath, '{"draft":"/tmp/dra') },
    { label: "missing", spoil: (inputsPath: string) => rmSync(inputsPath) },
  ])("opens review-loop's past run with 002-review-1 needing {} when its inputs.json is $label", async ({ spoil }) => {
    await withPastRunRead(
      (folder) => spoil(join(folder, "visits", "002-review-1", "inputs.json")),
      ({ result }) => {
        const reviewVisit = result?.visits.find(({ id }) => id === "002-review-1");

        expect(reviewVisit?.needs).toEqual({});
      },
    );
  });

  it("opens review-loop's past run with 002-review-1 needing {} and unreported when its visit folder is gone", async () => {
    await withPastRunRead(
      (folder) => rmSync(join(folder, "visits", "002-review-1"), { recursive: true, force: true }),
      ({ result }) => {
        expect(result?.visits.find(({ id }) => id === "002-review-1")).toMatchObject({ needs: {}, report: null });
      },
    );
  });

  it("opens review-loop's past run folder", async () => {
    await withPastRunSetup(async ({ context, collectionDir, workspace, opened }) => {
      const folder = await stoppedReviewLoopRun({ collectionDir, workspace });

      const answer = await answerFrame(JSON.stringify({ id: "r1", type: "folder.open", path: folder }), context);

      expect({ answer, opened }).toEqual({ answer: { id: "r1", type: "result", result: { opened: folder } }, opened: [folder] });
    });
  });

  it.each([
    { label: "a review-loop run folder the studio does not remember", runOf: ({ foreignFolder }: RunPaths) => foreignFolder },
    { label: "a path climbing out of the remembered workspace", runOf: ({ workspace }: RunPaths) => join(workspace, "..", "..", "etc") },
    { label: "the relative path review-loop-20261127-000000", runOf: () => "review-loop-20261127-000000" },
  ])("refuses with 'there is no test run <id>' for $label", async ({ runOf }) => {
    await withPastRunSetup(async ({ context, collectionDir, workspace }) => {
      const folder = await stoppedReviewLoopRun({ collectionDir, workspace });
      const scratch = mkdtempSync(join(tmpdir(), "floor-foreign-run-"));
      const foreignFolder = join(scratch, "review-loop-20261127-000000");

      try {
        cpSync(folder, foreignFolder, { recursive: true });
        const run = runOf({ workspace, foreignFolder });

        const answer = await answerFrame(JSON.stringify({ id: "r1", type: "test.read", run }), context);

        expect(answer).toEqual({ id: "r1", type: "refused", reason: `there is no test run ${run}` });
      } finally {
        rmSync(scratch, { recursive: true, force: true });
      }
    });
  });

  it("answers 001-build-1 of service-line's past run with no dispatch", async () => {
    await withPastRunSetup(
      async (setup) => {
        const folder = await stoppedServiceLineRun(setup);

        const { result } = await readAnswer(folder, setup);

        expect(result?.visits.map(({ id, dispatch }) => [id, dispatch])).toEqual([["001-build-1", undefined]]);
      },
      SERVICE_LINE_COLLECTION,
    );
  });
});
