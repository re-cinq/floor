import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stoppedReviewLoopRun, withPastRunSetup } from "./past-run.fixtures.js";
import { answerFrame } from "./requests.js";

afterEach(() => vi.unstubAllEnvs());

const outputsOf = (folder: string): string => join(folder, "visits", "001-write-1", "outputs");

describe("file.open", () => {
  it("opens draft.md inside review-loop's run folder", async () => {
    await withPastRunSetup(async ({ context, collectionDir, workspace, opened }) => {
      const draftPath = join(outputsOf(await stoppedReviewLoopRun({ collectionDir, workspace })), "draft.md");

      const answer = await answerFrame(JSON.stringify({ id: "r1", type: "file.open", path: draftPath }), context);

      expect({ answer, opened }).toEqual({ answer: { id: "r1", type: "result", result: { opened: draftPath } }, opened: [draftPath] });
    });
  });

  it("refuses 'is not inside a test run's folder' for a file outside every run folder", async () => {
    await withPastRunSetup(async ({ context, collectionDir, workspace, opened }) => {
      await stoppedReviewLoopRun({ collectionDir, workspace });
      const outsidePath = join(workspace, "notes.md");

      const answer = await answerFrame(JSON.stringify({ id: "r1", type: "file.open", path: outsidePath }), context);

      expect({ answer, opened }).toEqual({ answer: { id: "r1", type: "refused", reason: `${outsidePath} is not inside a test run's folder` }, opened: [] });
    });
  });

  it("refuses 'is not a file' for a folder inside the run folder", async () => {
    await withPastRunSetup(async ({ context, collectionDir, workspace, opened }) => {
      const outputsPath = outputsOf(await stoppedReviewLoopRun({ collectionDir, workspace }));

      const answer = await answerFrame(JSON.stringify({ id: "r1", type: "file.open", path: outputsPath }), context);

      expect({ answer, opened }).toEqual({ answer: { id: "r1", type: "refused", reason: `${outputsPath} is not a file` }, opened: [] });
    });
  });

  it("refuses 'is not a file' for a missing file inside the run folder", async () => {
    await withPastRunSetup(async ({ context, collectionDir, workspace, opened }) => {
      const missingPath = join(outputsOf(await stoppedReviewLoopRun({ collectionDir, workspace })), "missing.md");

      const answer = await answerFrame(JSON.stringify({ id: "r1", type: "file.open", path: missingPath }), context);

      expect({ answer, opened }).toEqual({ answer: { id: "r1", type: "refused", reason: `${missingPath} is not a file` }, opened: [] });
    });
  });

  it("refuses 'is not inside a test run's folder' for a symlink to a file outside the run folder", async () => {
    await withPastRunSetup(async ({ context, collectionDir, workspace, opened }) => {
      const scratch = mkdtempSync(join(tmpdir(), "floor-outside-file-"));

      try {
        const secretPath = join(scratch, "secret.md");
        const linkPath = join(outputsOf(await stoppedReviewLoopRun({ collectionDir, workspace })), "link.md");

        writeFileSync(secretPath, "secret\n");
        symlinkSync(secretPath, linkPath);

        const answer = await answerFrame(JSON.stringify({ id: "r1", type: "file.open", path: linkPath }), context);

        expect({ answer, opened }).toEqual({ answer: { id: "r1", type: "refused", reason: `${linkPath} is not inside a test run's folder` }, opened: [] });
      } finally {
        rmSync(scratch, { recursive: true, force: true });
      }
    });
  });
});
