import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stoppedReviewLoopRun, withPastRunSetup, type PastRunSetup } from "./past-run.fixtures.js";
import { answerFrame } from "./requests.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";
import { SNAPSHOT_FOLDER } from "./test-run-snapshot.js";

afterEach(() => vi.unstubAllEnvs());

interface PastReviewLoop {
  setup: PastRunSetup;
  folder: string;
  draftPath: string;
}

describe("test.visit of a past review-loop run", () => {
  it("refuses a visit 009-write-9 the run does not have with 'the run has no visit 009-write-9'", async () => {
    await inPastReviewLoop(async (past) => {
      expect(await askVisit(past, "009-write-9")).toEqual({
        id: "v1",
        type: "refused",
        reason: "the run has no visit 009-write-9",
      });
    });
  });

  it("gives the waiting 002-review-1 its draft need, the path, text and size of 001-write-1's draft", async () => {
    await inPastReviewLoop(async (past) => {
      expect(await askVisit(past, "002-review-1")).toMatchObject({
        id: "v1",
        result: { visit: "002-review-1", given: [{ name: "draft", kind: "file", ref: past.draftPath, text: "A draft about tides.\n", size: 21 }] },
      });
    });
  });

  it("gives 001-write-1 next review, the node its visit.json records after its success", async () => {
    await inPastReviewLoop(async (past) => {
      expect(await askVisit(past, "001-write-1")).toMatchObject({ id: "v1", result: { visit: "001-write-1", next: "review" } });
    });
  });

  it("gives the agent visit 001-write-1 answerActions, a report for success with its draft field and one for failed with draft among the others", async () => {
    await inPastReviewLoop(async (past) => {
      expect(await askVisit(past, "001-write-1")).toMatchObject({
        id: "v1",
        result: {
          visit: "001-write-1",
          answerActions: [
            {
              kind: "report",
              outcome: "success",
              description: "The draft is written to draft.md.",
              fields: [{ name: "draft", kind: "file", required: true, path: "draft.md" }],
              others: [],
            },
            { kind: "report", outcome: "failed", fields: [], others: [{ name: "draft", kind: "file", required: false }] },
          ],
        },
      });
    });
  });

  it("gives the agent visit 001-write-1 its prompt, the text of its prompt.md about tides", async () => {
    await inPastReviewLoop(async (past) => {
      const prompt = await readFile(visitFilePath(past, "001-write-1", "prompt.md"), "utf8");

      expect(await askVisit(past, "001-write-1")).toMatchObject({ id: "v1", result: { visit: "001-write-1", prompt } });
    });
  });

  it("gives the agent visit 001-write-1 its transcript, one stdout line for each line of its transcript.jsonl", async () => {
    await inPastReviewLoop(async (past) => {
      const file = await readFile(visitFilePath(past, "001-write-1", "transcript.jsonl"), "utf8");
      const transcript = file
        .split("\n")
        .filter(Boolean)
        .map((text) => ({ stream: "stdout", text }));

      expect(await askVisit(past, "001-write-1")).toMatchObject({ id: "v1", result: { visit: "001-write-1", transcript } });
    });
  });

  it("gives 001-write-1 its first transcript line only and transcriptCut true, when its transcript.jsonl is 3 lines of 600 KiB", async () => {
    await inPastReviewLoop(async (past) => {
      const lines = ["a", "b", "c"].map((letter) => letter.repeat(614_400));
      await writeFile(visitFilePath(past, "001-write-1", "transcript.jsonl"), lines.join("\n"));

      expect(await askVisit(past, "001-write-1")).toMatchObject({
        id: "v1",
        result: { visit: "001-write-1", transcript: [{ stream: "stdout", text: lines[0] }], transcriptCut: true },
      });
    });
  });

  it("gives 001-write-1 its prompt cut to the first 64 KiB and promptCut true, when its prompt.md is 100 KiB", async () => {
    await inPastReviewLoop(async (past) => {
      await writeFile(visitFilePath(past, "001-write-1", "prompt.md"), "a".repeat(102_400));

      expect(await askVisit(past, "001-write-1")).toMatchObject({
        id: "v1",
        result: { visit: "001-write-1", prompt: "a".repeat(65_536), promptCut: true },
      });
    });
  });

  it("refuses 001-write-1 with the cannot-read reason of its transcript.jsonl, when that file is a folder", async () => {
    await inPastReviewLoop(async (past) => {
      const transcriptPath = visitFilePath(past, "001-write-1", "transcript.jsonl");
      await replaceWithFolder(transcriptPath);

      expect(await askVisit(past, "001-write-1")).toEqual({
        id: "v1",
        type: "refused",
        reason: `cannot read ${transcriptPath}: EISDIR: illegal operation on a directory, read`,
      });
    });
  });

  it("still gives 002-review-1 its draft need as missing, without text or size, when 001-write-1's draft file is deleted", async () => {
    const { given, draftPath } = await givenOf002AfterChanging(rm);

    expect(given).toEqual([{ name: "draft", kind: "file", ref: draftPath, missing: true }]);
  });

  it("gives 002-review-1 its draft need as unreadable with the reason and no text or size, when 001-write-1's draft is a folder", async () => {
    const { given, draftPath } = await givenOf002AfterChanging(replaceWithFolder);

    expect(given).toEqual([
      { name: "draft", kind: "file", ref: draftPath, unreadable: "EISDIR: illegal operation on a directory, read" },
    ]);
  });

  it("gives 002-review-1 its draft need cut to the first 64 KiB as text, with the full size 102400 and cut true, when 001-write-1's draft is 100 KiB", async () => {
    const { given, draftPath } = await givenOf002AfterChanging((path) => writeFile(path, "a".repeat(102_400)));

    expect(given).toEqual([{ name: "draft", kind: "file", ref: draftPath, text: "a".repeat(65_536), size: 102_400, cut: true }]);
  });

  it("gives 002-review-1 its draft need as binary with size 12 and no text, when 001-write-1's draft is a PNG header with NUL bytes", async () => {
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const { given, draftPath } = await givenOf002AfterChanging((path) => writeFile(path, pngHeader));

    expect(given).toEqual([{ name: "draft", kind: "file", ref: draftPath, size: 12, binary: true }]);
  });
});

describe("test.visit of a past run whose definitions folder is gone", () => {
  it("still gives 002-review-1 its draft need as a value with ref of the draft path and no text", async () => {
    await inPastReviewLoop(async (past) => {
      await rm(join(past.folder, SNAPSHOT_FOLDER), { recursive: true, force: true });
      const { result } = (await askVisit(past, "002-review-1")) as { result: { given: unknown } };

      expect(result.given).toEqual([{ name: "draft", kind: "value", ref: past.draftPath, size: past.draftPath.length }]);
    });
  });

  it("answers answerActions [] for 002-review-1", async () => {
    await inPastReviewLoop(async (past) => {
      await rm(join(past.folder, SNAPSHOT_FOLDER), { recursive: true, force: true });
      const { result } = (await askVisit(past, "002-review-1")) as { result: { answerActions: unknown } };

      expect(result.answerActions).toEqual([]);
    });
  });
});

describe("a test run the studio does not have", () => {
  it("refuses test.visit for run no-such-run with 'there is no test run no-such-run'", async () => {
    const request = {
      id: "q1",
      type: "test.visit",
      run: "no-such-run",
      visit: "001-write-1",
    };

    expect(await answerFrame(JSON.stringify(request), IDLE_CONTEXT)).toEqual({
      id: "q1",
      type: "refused",
      reason: "there is no test run no-such-run",
    });
  });
});

async function inPastReviewLoop(body: (past: PastReviewLoop) => Promise<void>): Promise<void> {
  await withPastRunSetup(async (setup) => {
    const folder = await stoppedReviewLoopRun(setup);

    await body({ setup, folder, draftPath: join(folder, "visits", "001-write-1", "outputs", "draft.md") });
  });
}

function visitFilePath({ folder }: PastReviewLoop, visit: string, fileName: string): string {
  return join(folder, "visits", visit, fileName);
}

function askVisit({ setup, folder }: PastReviewLoop, visit: string) {
  return answerFrame(JSON.stringify({ id: "v1", type: "test.visit", run: folder, visit }), setup.context);
}

async function replaceWithFolder(path: string): Promise<void> {
  await rm(path);
  await mkdir(path);
}

async function givenOf002AfterChanging(changeDraft: (draftPath: string) => Promise<void>) {
  let outcome = { given: [] as unknown, draftPath: "" };

  await inPastReviewLoop(async (past) => {
    await changeDraft(past.draftPath);

    outcome = { given: ((await askVisit(past, "002-review-1")) as { result: { given: unknown } }).result.given, draftPath: past.draftPath };
  });

  return outcome;
}
