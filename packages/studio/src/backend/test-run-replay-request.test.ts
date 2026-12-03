import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { resultFrame } from "../protocol.js";
import { contextOver } from "./agent-run.fixtures.js";
import { answerFrame } from "./requests.js";
import { readVisitRecord, visitFolderOf } from "./test-run-visit-files.js";
import { allRunsIdle, settleRunOnDisk, startedFolderOf, startedRunOf, startReviewLoop, withRegisteredReviewLoop, withRememberedSetup } from "./test-run-session.fixtures.js";

const pastRun = z.object({ visits: z.array(z.object({ id: z.string(), report: z.object({ outcome: z.string() }).nullish() })) });

describe("test.replay", () => {
  it(
    "refuses test.replay from 002-review-1 of a review-loop run still waiting, with 'cancel run <run> before replaying from it', and creates no run folder",
    async () => {
      await withRegisteredReviewLoop(async ({ context, workspace }, session) => {
        const foldersBefore = readdirSync(workspace);
        const answer = await answerFrame(JSON.stringify({ id: "r1", type: "test.replay", run: session.id, visit: "002-review-1" }), context);

        expect({ answer, newFolders: readdirSync(workspace).filter((name) => !foldersBefore.includes(name)) }).toEqual({
          answer: { id: "r1", type: "refused", reason: `cancel run ${session.id} before replaying from it` },
          newFolders: [],
        });
      });
    },
    10_000,
  );

  it(
    "refuses test.replay from 002-review-1 of a finished past run with 'the line on disk no longer sends 001-write-1's success to review', and creates no run folder",
    async () => {
      await withRememberedSetup(async ({ context, collectionDir, workspace }) => {
        const run = startedFolderOf(await startReviewLoop(workspace, context));
        settleRunOnDisk(run);
        const { context: restarted } = contextOver(collectionDir, context.runEnv);
        const lineFile = join(collectionDir, "review-loop", "assembly-line.yaml");
        writeFileSync(lineFile, readFileSync(lineFile, "utf8").replace("to: review\n      on: success", "to: abandoned\n      on: success"));
        const foldersBefore = readdirSync(workspace);

        const answer = await answerFrame(JSON.stringify({ id: "r1", type: "test.replay", run, visit: "002-review-1" }), restarted);

        expect({ answer, newFolders: readdirSync(workspace).filter((name) => !foldersBefore.includes(name)) }).toEqual({
          answer: { id: "r1", type: "refused", reason: "the line on disk no longer sends 001-write-1's success to review" },
          newFolders: [],
        });
      });
    },
    10_000,
  );

  it(
    "refuses test.replay from 009-nope-1, a visit the run does not have, with 'run <run> has no visit 009-nope-1', and creates no run folder",
    async () => {
      await withRememberedSetup(async ({ context, workspace }) => {
        const run = startedFolderOf(await startReviewLoop(workspace, context));
        settleRunOnDisk(run);
        const foldersBefore = readdirSync(workspace);

        const answer = await answerFrame(JSON.stringify({ id: "r1", type: "test.replay", run, visit: "009-nope-1" }), context);

        expect({ answer, newFolders: readdirSync(workspace).filter((name) => !foldersBefore.includes(name)) }).toEqual({
          answer: { id: "r1", type: "refused", reason: `run ${run} has no visit 009-nope-1` },
          newFolders: [],
        });
      });
    },
    10_000,
  );

  it(
    "replays a settled review-loop run from 002-review-1 into a new folder beside it, with 001-write-1 copied and 002-review-1 waiting again",
    async () => {
      await withRememberedSetup(async ({ context, workspace }) => {
        const oldFolder = startedFolderOf(await startReviewLoop(workspace, context));
        settleRunOnDisk(oldFolder);

        const answer = await answerFrame(JSON.stringify({ id: "r1", type: "test.replay", run: oldFolder, visit: "002-review-1" }), context);
        const { run, folder } = startedRunOf(answer);
        const session = context.testRuns.get(run);

        await session?.idle();
        const { status, visits } = session?.state() ?? { status: undefined, visits: [] };

        expect({
          status,
          besideOldFolder: dirname(folder) === dirname(oldFolder) && folder !== oldFolder,
          visits: visits.map(({ id, report }) => ({ id, outcome: report?.outcome ?? null })),
        }).toEqual({
          status: "waiting",
          besideOldFolder: true,
          visits: [{ id: "001-write-1", outcome: "success" }, { id: "002-review-1", outcome: null }],
        });
      });
    },
    10_000,
  );

  it(
    "copies 001-write-1's visit.json with its draft ref pointing into the new run folder, the draft text unchanged",
    async () => {
      await withRememberedSetup(async ({ context, workspace }) => {
        const oldFolder = startedFolderOf(await startReviewLoop(workspace, context));
        settleRunOnDisk(oldFolder);
        const producedOf = async (runFolder: string) => (await readVisitRecord(visitFolderOf(runFolder, "001-write-1")))?.produced;
        const oldDraft = readFileSync((await producedOf(oldFolder))?.draft ?? "", "utf8");

        const { folder } = startedRunOf(await answerFrame(JSON.stringify({ id: "r1", type: "test.replay", run: oldFolder, visit: "002-review-1" }), context));
        const copiedDraft = join(folder, "visits", "001-write-1", "outputs", "draft.md");

        expect({ produced: await producedOf(folder), draftText: readFileSync(copiedDraft, "utf8") }).toEqual({
          produced: { draft: copiedDraft },
          draftText: oldDraft,
        });
      });
    },
    10_000,
  );

  it(
    "reads the replayed run back as a past run with 001-write-1 success and 002-review-1 unreported, after a restart",
    async () => {
      await withRememberedSetup(async ({ context, collectionDir, workspace }) => {
        const oldFolder = startedFolderOf(await startReviewLoop(workspace, context));
        settleRunOnDisk(oldFolder);
        const { folder } = startedRunOf(await answerFrame(JSON.stringify({ id: "r1", type: "test.replay", run: oldFolder, visit: "002-review-1" }), context));
        await allRunsIdle(context);
        const { context: restarted } = contextOver(collectionDir, context.runEnv);

        const { visits } = pastRun.parse(resultFrame.parse(await answerFrame(JSON.stringify({ id: "r2", type: "test.read", run: folder }), restarted)).result);

        expect(visits.map(({ id, report }) => ({ id, outcome: report?.outcome ?? null }))).toEqual([{ id: "001-write-1", outcome: "success" }, { id: "002-review-1", outcome: null }]);
      });
    },
    10_000,
  );
});
