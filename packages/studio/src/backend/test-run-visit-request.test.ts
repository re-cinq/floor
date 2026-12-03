import { rm, writeFile } from "node:fs/promises";
import { afterEach, describe, expect, it } from "vitest";
import { REVIEW_LOOP_COLLECTION } from "./test-run.fixtures.js";
import { WRITES_DRAFT, startedReviewLoop } from "./test-run-session.fixtures.js";
import { answerFrame } from "./requests.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";
import { closeStartedStudios, withFakeClaude } from "./studio.fixtures.js";

afterEach(closeStartedStudios);

describe("test.visit", () => {
  it(
    "refuses a visit 009-write-9 the started review-loop run does not have with 'the run has no visit 009-write-9'",
    async () => {
      await withFakeClaude(
        WRITES_DRAFT,
        async (client, folder) => {
          const { changed } = await startedReviewLoop(client, folder);

          client.send({ id: "v1", type: "test.visit", run: changed.run, visit: "009-write-9" });

          expect(await client.nextOfType("refused")).toEqual({ id: "v1", type: "refused", reason: "the run has no visit 009-write-9" });
        },
        REVIEW_LOOP_COLLECTION,
      );
    },
    10_000,
  );

  it(
    "gives the waiting 002-review-1 of the started review-loop run its draft need, the path, text and size of 001-write-1's draft",
    async () => {
      await withFakeClaude(
        WRITES_DRAFT,
        async (client, folder) => {
          const { changed, draftPath } = await startedReviewLoop(client, folder);

          client.send({ id: "v1", type: "test.visit", run: changed.run, visit: "002-review-1" });

          expect(await client.nextOfType("result")).toMatchObject({
            id: "v1",
            result: { visit: "002-review-1", given: [{ name: "draft", kind: "file", ref: draftPath, text: "A draft about tides.\n", size: 21 }] },
          });
        },
        REVIEW_LOOP_COLLECTION,
      );
    },
    10_000,
  );

  it(
    "still gives 002-review-1 its draft need as missing, without text or size, when 001-write-1's draft file is deleted",
    async () => {
      const { given, draftPath } = await givenOf002AfterChanging(rm);

      expect(given).toEqual([{ name: "draft", kind: "file", ref: draftPath, missing: true }]);
    },
    10_000,
  );

  it(
    "gives 002-review-1 its draft need cut to the first 64 KiB as text, with the full size 102400 and cut true, when 001-write-1's draft is 100 KiB",
    async () => {
      const { given, draftPath } = await givenOf002AfterChanging((path) => writeFile(path, "a".repeat(102_400)));

      expect(given).toEqual([{ name: "draft", kind: "file", ref: draftPath, text: "a".repeat(65_536), size: 102_400, cut: true }]);
    },
    10_000,
  );

  it(
    "gives 002-review-1 its draft need as binary with size 12 and no text, when 001-write-1's draft is a PNG header with NUL bytes",
    async () => {
      const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
      const { given, draftPath } = await givenOf002AfterChanging((path) => writeFile(path, pngHeader));

      expect(given).toEqual([{ name: "draft", kind: "file", ref: draftPath, size: 12, binary: true }]);
    },
    10_000,
  );
});

describe("a test run the studio does not have", () => {
  it("refuses test.visit for run no-such-run with 'there is no test run no-such-run'", async () => {
    const request = { id: "q1", type: "test.visit", run: "no-such-run", visit: "001-write-1" };

    expect(await answerFrame(JSON.stringify(request), IDLE_CONTEXT)).toEqual({ id: "q1", type: "refused", reason: "there is no test run no-such-run" });
  });
});

async function givenOf002AfterChanging(changeDraft: (draftPath: string) => Promise<void>) {
  let outcome = { given: [] as unknown, draftPath: "" };

  await withFakeClaude(
    WRITES_DRAFT,
    async (client, folder) => {
      const { changed, draftPath } = await startedReviewLoop(client, folder);
      await changeDraft(draftPath);

      client.send({ id: "v1", type: "test.visit", run: changed.run, visit: "002-review-1" });

      outcome = { given: ((await client.nextOfType("result")).result as { given: unknown }).given, draftPath };
    },
    REVIEW_LOOP_COLLECTION,
  );

  return outcome;
}
