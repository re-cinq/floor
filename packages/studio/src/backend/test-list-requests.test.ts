import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { answerFrame } from "./requests.js";
import { PAST_STARTED_AT, settledReviewLoopRun, siblingWorkspace, stoppedReviewLoopRun, withPastRunSetup, type PastRunSetup } from "./past-run.fixtures.js";

afterEach(() => vi.unstubAllEnvs());

const listRequest = { id: "t4", type: "test.list" };

const ONE_MINUTE_LATER = "2026-11-27T14:13:30.000Z";

function rememberLineSharing(configFolder: string, collectionDir: string, line: string, workspace: string): void {
  const file = join(configFolder, "floor-studio", "last-tests.json");
  const remembered = JSON.parse(readFileSync(file, "utf8")) as Record<string, object>;

  writeFileSync(file, JSON.stringify({ ...remembered, [collectionDir]: { ...remembered[collectionDir], [line]: { workspace, entered: {}, workspaces: [workspace] } } }));
}

const listed = ({ context }: Pick<PastRunSetup, "context">) => answerFrame(JSON.stringify(listRequest), context);

async function expectNothingListed(spoil: (placed: { folder: string; workspace: string }) => void): Promise<void> {
  await withPastRunSetup(async (setup) => {
    spoil({ folder: await stoppedReviewLoopRun(setup), workspace: setup.workspace });

    expect(await listed(setup)).toEqual({ id: "t4", type: "result", result: [] });
  });
}

describe("test.list of past runs", () => {
  it("lists the runs of both workspaces review-loop was started in, newest first", async () => {
    await withPastRunSetup(async (setup) => {
      const first = await stoppedReviewLoopRun(setup);
      const second = await stoppedReviewLoopRun({ ...setup, workspace: siblingWorkspace(setup.workspace) }, { startedAt: ONE_MINUTE_LATER });

      expect(await listed(setup)).toEqual({
        id: "t4",
        type: "result",
        result: [
          { run: second, line: "review-loop", folder: second, status: "stopped", startedAt: ONE_MINUTE_LATER },
          { run: first, line: "review-loop", folder: first, status: "stopped", startedAt: PAST_STARTED_AT },
        ],
      });
    });
  });

  it("lists review-loop's run once when line review shares its workspace", async () => {
    await withPastRunSetup(async (setup) => {
      const folder = await stoppedReviewLoopRun(setup);
      rememberLineSharing(setup.configFolder, setup.collectionDir, "review", setup.workspace);

      expect(await listed(setup)).toEqual({
        id: "t4",
        type: "result",
        result: [{ run: folder, line: "review-loop", folder, status: "stopped", startedAt: PAST_STARTED_AT }],
      });
    });
  });

  it("lists review-loop's settled run as settled with its finished ending", async () => {
    await withPastRunSetup(async (setup) => {
      const folder = await settledReviewLoopRun(setup);

      expect(await listed(setup)).toEqual({
        id: "t4",
        type: "result",
        result: [{ run: folder, line: "review-loop", folder, status: "settled", startedAt: PAST_STARTED_AT, ending: { outcome: "finished" } }],
      });
    });
  });

  it("answers [] when the remembered workspace was deleted", async () => {
    await expectNothingListed(({ workspace }) => rmSync(workspace, { recursive: true, force: true }));
  });

  it("answers [] when run.json is not json", async () => {
    await expectNothingListed(({ folder }) => writeFileSync(join(folder, "run.json"), "{not json"));
  });
});
