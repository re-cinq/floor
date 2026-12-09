import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { REVIEW_LOOP_COLLECTION } from "./test-run.fixtures.js";
import { WRITES_DRAFT } from "./fake-agents.fixtures.js";
import { startReviewLoop, startedFolderOf, startedReviewLoop, withRememberedSetup } from "./test-run-session.fixtures.js";
import { answerFrame } from "./requests.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";
import { contextOver } from "./agent-run.fixtures.js";
import { SNAPSHOT_FOLDER } from "./test-run-snapshot.js";
import { closeStartedStudios, withFakeClaude, type Client } from "./studio.fixtures.js";

afterEach(closeStartedStudios);

describe("test.visit", () => {
  it("refuses a visit 009-write-9 the started review-loop run does not have with 'the run has no visit 009-write-9'", async () => {
    await inStartedReviewLoop(async (client, started) => {
      expect(await askVisit(client, started, "009-write-9", "refused")).toEqual({
        id: "v1",
        type: "refused",
        reason: "the run has no visit 009-write-9",
      });
    });
  }, 10_000);

  it("gives the waiting 002-review-1 of the started review-loop run its draft need, the path, text and size of 001-write-1's draft", async () => {
    await inStartedReviewLoop(async (client, started) => {
      const { draftPath } = started;

      expect(await askVisit(client, started, "002-review-1")).toMatchObject({
        id: "v1",
        result: { visit: "002-review-1", given: [{ name: "draft", kind: "file", ref: draftPath, text: "A draft about tides.\n", size: 21 }] },
      });
    });
  }, 10_000);

  it("gives 001-write-1 of the started review-loop run next review, the node its visit.json records after its success", async () => {
    await inStartedReviewLoop(async (client, started) => {
      expect(await askVisit(client, started, "001-write-1")).toMatchObject({ id: "v1", result: { visit: "001-write-1", next: "review" } });
    });
  }, 10_000);

  it("gives the agent visit 001-write-1 of the started review-loop run answerActions, a report for success with its draft field and one for failed with draft among the others", async () => {
    await inStartedReviewLoop(async (client, started) => {
      expect(await askVisit(client, started, "001-write-1")).toMatchObject({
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
  }, 10_000);

  it("gives the agent visit 001-write-1 of the started review-loop run its prompt, the text of its prompt.md about tides", async () => {
    await inStartedReviewLoop(async (client, started) => {
      const prompt = await readFile(visitFilePath(started, "001-write-1", "prompt.md"), "utf8");

      expect(await askVisit(client, started, "001-write-1")).toMatchObject({ id: "v1", result: { visit: "001-write-1", prompt } });
    });
  }, 10_000);

  it("gives the agent visit 001-write-1 of the started review-loop run its transcript, one stdout line for each line of its transcript.jsonl", async () => {
    await inStartedReviewLoop(async (client, started) => {
      const file = await readFile(visitFilePath(started, "001-write-1", "transcript.jsonl"), "utf8");
      const transcript = file
        .split("\n")
        .filter(Boolean)
        .map((text) => ({ stream: "stdout", text }));

      expect(await askVisit(client, started, "001-write-1")).toMatchObject({ id: "v1", result: { visit: "001-write-1", transcript } });
    });
  }, 10_000);

  it("gives 001-write-1 its first transcript line only and transcriptCut true, when its transcript.jsonl is 3 lines of 600 KiB", async () => {
    await inStartedReviewLoop(async (client, started) => {
      const lines = ["a", "b", "c"].map((letter) => letter.repeat(614_400));
      await writeFile(visitFilePath(started, "001-write-1", "transcript.jsonl"), lines.join("\n"));

      expect(await askVisit(client, started, "001-write-1")).toMatchObject({
        id: "v1",
        result: { visit: "001-write-1", transcript: [{ stream: "stdout", text: lines[0] }], transcriptCut: true },
      });
    });
  }, 10_000);

  it("gives 001-write-1 its prompt cut to the first 64 KiB and promptCut true, when its prompt.md is 100 KiB", async () => {
    await inStartedReviewLoop(async (client, started) => {
      await writeFile(visitFilePath(started, "001-write-1", "prompt.md"), "a".repeat(102_400));

      expect(await askVisit(client, started, "001-write-1")).toMatchObject({
        id: "v1",
        result: { visit: "001-write-1", prompt: "a".repeat(65_536), promptCut: true },
      });
    });
  }, 10_000);

  it("refuses 001-write-1 with the cannot-read reason of its transcript.jsonl, when that file is a folder", async () => {
    await inStartedReviewLoop(async (client, started) => {
      const transcriptPath = visitFilePath(started, "001-write-1", "transcript.jsonl");
      await replaceWithFolder(transcriptPath);

      expect(await askVisit(client, started, "001-write-1", "refused")).toEqual({
        id: "v1",
        type: "refused",
        reason: `cannot read ${transcriptPath}: EISDIR: illegal operation on a directory, read`,
      });
    });
  }, 10_000);

  it("still gives 002-review-1 its draft need as missing, without text or size, when 001-write-1's draft file is deleted", async () => {
    const { given, draftPath } = await givenOf002AfterChanging(rm);

    expect(given).toEqual([{ name: "draft", kind: "file", ref: draftPath, missing: true }]);
  }, 10_000);

  it("gives 002-review-1 its draft need as unreadable with the reason and no text or size, when 001-write-1's draft is a folder", async () => {
    const { given, draftPath } = await givenOf002AfterChanging(replaceWithFolder);

    expect(given).toEqual([
      { name: "draft", kind: "file", ref: draftPath, unreadable: "EISDIR: illegal operation on a directory, read" },
    ]);
  }, 10_000);

  it("gives 002-review-1 its draft need cut to the first 64 KiB as text, with the full size 102400 and cut true, when 001-write-1's draft is 100 KiB", async () => {
    const { given, draftPath } = await givenOf002AfterChanging((path) => writeFile(path, "a".repeat(102_400)));

    expect(given).toEqual([{ name: "draft", kind: "file", ref: draftPath, text: "a".repeat(65_536), size: 102_400, cut: true }]);
  }, 10_000);

  it("gives 002-review-1 its draft need as binary with size 12 and no text, when 001-write-1's draft is a PNG header with NUL bytes", async () => {
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const { given, draftPath } = await givenOf002AfterChanging((path) => writeFile(path, pngHeader));

    expect(given).toEqual([{ name: "draft", kind: "file", ref: draftPath, size: 12, binary: true }]);
  }, 10_000);
});

describe("test.visit of a past run whose definitions folder is gone", () => {
  it("still gives 002-review-1 its draft need as a value with ref of the draft path and no text, after a restart", async () => {
    await withRememberedSetup(async (setup) => {
      const { folder, result } = await visitAfterSnapshotGone(setup);
      const draftPath = join(folder, "visits", "001-write-1", "outputs", "draft.md");

      expect(result.given).toEqual([{ name: "draft", kind: "value", ref: draftPath, size: draftPath.length }]);
    });
  }, 10_000);

  it("answers answerActions [] for 002-review-1, after a restart", async () => {
    await withRememberedSetup(async (setup) => {
      expect((await visitAfterSnapshotGone(setup)).result.answerActions).toEqual([]);
    });
  }, 10_000);
});

async function visitAfterSnapshotGone({ context, collectionDir, workspace }: Parameters<Parameters<typeof withRememberedSetup>[0]>[0]) {
  const folder = startedFolderOf(await startReviewLoop(workspace, context));

  await rm(join(folder, SNAPSHOT_FOLDER), { recursive: true, force: true });

  const request = { id: "v1", type: "test.visit", run: folder, visit: "002-review-1" };
  const { result } = (await answerFrame(JSON.stringify(request), contextOver(collectionDir, context.runEnv).context)) as { result: { given: unknown; answerActions: unknown } };

  return { folder, result };
}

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

type StartedReviewLoop = Awaited<ReturnType<typeof startedReviewLoop>>;

function inStartedReviewLoop(body: (client: Client, started: StartedReviewLoop) => Promise<void>): Promise<void> {
  return withFakeClaude(WRITES_DRAFT, async (client, folder) => body(client, await startedReviewLoop(client, folder)), REVIEW_LOOP_COLLECTION);
}

function visitFilePath({ started }: StartedReviewLoop, visit: string, fileName: string): string {
  return join((started.result as { folder: string }).folder, "visits", visit, fileName);
}

function askVisit<Answer extends "result" | "refused" = "result">(
  client: Client,
  { changed }: StartedReviewLoop,
  visit: string,
  answer: Answer = "result" as Answer,
) {
  client.send({ id: "v1", type: "test.visit", run: changed.run, visit });

  return client.nextOfType(answer);
}

async function replaceWithFolder(path: string): Promise<void> {
  await rm(path);
  await mkdir(path);
}

async function givenOf002AfterChanging(changeDraft: (draftPath: string) => Promise<void>) {
  let outcome = { given: [] as unknown, draftPath: "" };

  await inStartedReviewLoop(async (client, started) => {
    await changeDraft(started.draftPath);

    outcome = { given: ((await askVisit(client, started, "002-review-1")).result as { given: unknown }).given, draftPath: started.draftPath };
  });

  return outcome;
}
