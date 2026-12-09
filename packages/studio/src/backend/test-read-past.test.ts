import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BagEntry } from "../test-run/test-run-state.js";
import { answerFrame } from "./requests.js";
import { contextOver } from "./agent-run.fixtures.js";
import { SNAPSHOT_FOLDER } from "./test-run-snapshot.js";
import { TIMELINE_FILE } from "./test-run-timeline.js";
import { SERVICE_LINE_COLLECTION } from "./test-run.fixtures.js";
import { WRITES_DRAFT } from "./fake-agents.fixtures.js";
import { settleRunOnDisk, startedFolderOf, startReviewLoop, withRememberedSetup, withTestRunSetup } from "./test-run-session.fixtures.js";

afterEach(() => vi.unstubAllEnvs());

interface Answer {
  result?: { folder: string; permission?: string; lineId: string; status: string; ending?: { outcome: string }; actions: unknown; visits: { id: string; needs?: Record<string, string>; report?: { outcome: string }; dispatch?: { tag: string } }[]; bag?: BagEntry[] };
}

interface RunPaths {
  workspace: string;
  foreignFolder: string;
}

const readAnswer = async (run: string, context: Parameters<typeof answerFrame>[1]): Promise<Answer> =>
  (await answerFrame(JSON.stringify({ id: "r1", type: "test.read", run }), context)) as Answer;

const withPastRunRead = async (
  beforeRestart: (folder: string) => void,
  body: (past: { folder: string; result: Answer["result"] }) => void,
): Promise<void> =>
  withRememberedSetup(async ({ context, collectionDir, workspace }) => {
    const folder = startedFolderOf(await startReviewLoop(workspace, context));
    beforeRestart(folder);

    const { result } = await readAnswer(folder, contextOver(collectionDir, context.runEnv).context);

    body({ folder, result });
  });

const keepAsIs = (): void => undefined;

const stripPermissionFromRunJson = (folder: string): void => {
  settleRunOnDisk(folder);
  const summaryPath = join(folder, "run.json");
  const summary: Record<string, unknown> = JSON.parse(readFileSync(summaryPath, "utf8"));

  delete summary.permission;
  writeFileSync(summaryPath, JSON.stringify(summary));
};

describe("test.read of a past run", () => {
  it("answers review-loop's stopped state with 001-write-1 success and 002-review-1 unreported after a restart", async () => {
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

  it("answers permission bypass for a review-loop run started with bypass", async () => {
    await withRememberedSetup(async ({ context, collectionDir, workspace }) => {
      const folder = startedFolderOf(await startReviewLoop(workspace, context, "bypass"));

      settleRunOnDisk(folder);

      const { result } = await readAnswer(folder, contextOver(collectionDir, context.runEnv).context);

      expect(result?.permission).toBe("bypass");
    });
  });

  it("answers no permission for a run whose run.json has none", async () => {
    await withPastRunRead(stripPermissionFromRunJson, ({ result }) => {
      expect(result && "permission" in result).toBe(false);
    });
  });

  it("answers 001-write-1 unreported when its visit.json is not JSON after a restart", async () => {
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

  it("answers review-loop's visits when timeline.jsonl ends in a half-written line after a restart", async () => {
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

  it("answers review-loop's past bag with topic from the start and draft by 001-write-1 after a restart", async () => {
    await withPastRunRead(keepAsIs, ({ folder, result }) => {
      expect(result?.bag).toEqual([
        { name: "topic", kind: "value", ref: "tides", by: "start" },
        { name: "draft", kind: "file", ref: join(folder, "visits", "001-write-1", "outputs", "draft.md"), by: "001-write-1" },
      ]);
    });
  });

  it("answers review-loop's past state without a bag when its definitions folder is gone after a restart", async () => {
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

  it("answers review-loop's settled state with its finished ending after a restart", async () => {
    await withPastRunRead(settleRunOnDisk, ({ folder, result }) => {
      expect(result).toMatchObject({ folder, lineId: "review-loop", status: "settled", ending: { outcome: "finished" } });
    });
  });

  it("answers 002-review-1 of review-loop's past run with the needs draft from its inputs.json after a restart", async () => {
    await withPastRunRead(keepAsIs, ({ folder, result }) => {
      const draftPath = join(folder, "visits", "001-write-1", "outputs", "draft.md");

      expect(result?.visits.find(({ id }) => id === "002-review-1")).toMatchObject({ needs: { draft: draftPath } });
    });
  });

  it.each([
    { label: "not JSON", spoil: (inputsPath: string) => writeFileSync(inputsPath, '{"draft":"/tmp/dra') },
    { label: "missing", spoil: (inputsPath: string) => rmSync(inputsPath) },
  ])("opens review-loop's past run with 002-review-1 needing {} when its inputs.json is $label after a restart", async ({ spoil }) => {
    await withPastRunRead(
      (folder) => spoil(join(folder, "visits", "002-review-1", "inputs.json")),
      ({ result }) => {
        const reviewVisit = result?.visits.find(({ id }) => id === "002-review-1");

        expect(reviewVisit?.needs).toEqual({});
      },
    );
  });

  it("opens review-loop's past run with 002-review-1 needing {} and unreported when its visit folder is gone after a restart", async () => {
    await withPastRunRead(
      (folder) => rmSync(join(folder, "visits", "002-review-1"), { recursive: true, force: true }),
      ({ result }) => {
        expect(result?.visits.find(({ id }) => id === "002-review-1")).toMatchObject({ needs: {}, report: null });
      },
    );
  });

  it("opens review-loop's past run folder after a restart", async () => {
    await withRememberedSetup(async ({ context, collectionDir, workspace }) => {
      const folder = startedFolderOf(await startReviewLoop(workspace, context));
      const restarted = contextOver(collectionDir, context.runEnv);

      const answer = await answerFrame(JSON.stringify({ id: "r1", type: "folder.open", path: folder }), restarted.context);

      expect({ answer, opened: restarted.opened }).toEqual({ answer: { id: "r1", type: "result", result: { opened: folder } }, opened: [folder] });
    });
  });

  it.each([
    { label: "a review-loop run folder the studio does not remember", runOf: ({ foreignFolder }: RunPaths) => foreignFolder },
    { label: "a path climbing out of the remembered workspace", runOf: ({ workspace }: RunPaths) => join(workspace, "..", "..", "etc") },
    { label: "the relative path review-loop-20261127-000000", runOf: () => "review-loop-20261127-000000" },
  ])("refuses with 'there is no test run <id>' for $label after a restart", async ({ runOf }) => {
    await withRememberedSetup(async ({ context, collectionDir, workspace }) => {
      const folder = startedFolderOf(await startReviewLoop(workspace, context));
      const scratch = mkdtempSync(join(tmpdir(), "floor-foreign-run-"));
      const foreignFolder = join(scratch, "review-loop-20261127-000000");

      try {
        cpSync(folder, foreignFolder, { recursive: true });
        const run = runOf({ workspace, foreignFolder });

        const answer = await answerFrame(JSON.stringify({ id: "r1", type: "test.read", run }), contextOver(collectionDir, context.runEnv).context);

        expect(answer).toEqual({ id: "r1", type: "refused", reason: `there is no test run ${run}` });
      } finally {
        rmSync(scratch, { recursive: true, force: true });
      }
    });
  });

  it("answers 001-build-1 of service-line's past run with no dispatch after a restart", async () => {
    const configFolder = mkdtempSync(join(tmpdir(), "floor-last-tests-"));
    vi.stubEnv("XDG_CONFIG_HOME", configFolder);

    try {
      await withTestRunSetup(
        WRITES_DRAFT,
        async ({ context, collectionDir, workspace }) => {
          const start = { id: "t1", type: "test.start", line: "service-line", workspace, entered: {}, permission: "acceptEdits" };
          const folder = startedFolderOf(await answerFrame(JSON.stringify(start), context));
          await Promise.all([...context.testRuns.values()].map((session) => session.idle()));

          const { result } = await readAnswer(folder, contextOver(collectionDir, context.runEnv).context);

          expect(result?.visits.map(({ id, dispatch }) => [id, dispatch])).toEqual([["001-build-1", undefined]]);
        },
        SERVICE_LINE_COLLECTION,
      );
    } finally {
      rmSync(configFolder, { recursive: true, force: true });
    }
  });
});
