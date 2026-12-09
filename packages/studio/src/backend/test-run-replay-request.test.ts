import { chmodSync, mkdirSync, lstatSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { resultFrame } from "../protocol.js";
import { contextOver } from "./agent-run.fixtures.js";
import { answerFrame } from "./requests.js";
import { SNAPSHOT_FOLDER } from "./test-run-snapshot.js";
import { readRunSummary } from "./test-run-timeline.js";
import { readVisitRecord, visitFolderOf } from "./test-run-visit-files.js";
import { SLEEPS_THEN_WRITES, WRITES_ITS_PROMPT } from "./fake-agents.fixtures.js";
import { allRunsIdle, replayAnswerAndNewFolders, replayedReviewLoop, settleRunOnDisk, startedFolderOf, startedRunOf, startReviewLoop, startReviewLoopOnTides, untilAgentSpeaks, withRegisteredReviewLoop, withRememberedSetup, withTestRunSetup } from "./test-run-session.fixtures.js";

const replaySource = z.object({ replayOf: z.object({ run: z.string(), visit: z.string() }) });

function filesUnder(folder: string): Record<string, string> {
  const paths = readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((path) => lstatSync(join(folder, path)).isFile());

  return Object.fromEntries(paths.sort().map((path) => [path, readFileSync(join(folder, path)).toString("base64")]));
}

interface UnreadableOutputsReplay {
  context: Parameters<typeof answerFrame>[1];
  workspace: string;
  run: string;
  visit: string;
  settleMs?: number;
}

async function replayWithUnreadableOutputs({ context, workspace, run, visit, settleMs = 0 }: UnreadableOutputsReplay) {
  const outputsFolder = join(run, "visits", "001-write-1", "outputs");
  chmodSync(outputsFolder, 0o000);
  const foldersBefore = readdirSync(workspace);

  try {
    const answer = await answerFrame(JSON.stringify({ id: "r1", type: "test.replay", run, visit, permission: "acceptEdits" }), context);
    await new Promise((resolve) => setTimeout(resolve, settleMs));

    return { answer, newFolders: readdirSync(workspace).filter((name) => !foldersBefore.includes(name)) };
  } finally {
    chmodSync(outputsFolder, 0o755);
  }
}

const pastRun = z.object({ visits: z.array(z.object({ id: z.string(), report: z.object({ outcome: z.string() }).nullish() })) });

describe("test.replay", () => {
  it(
    "refuses test.replay from 002-review-1 of a review-loop run still waiting, with 'cancel run <run> before replaying from it', and creates no run folder",
    async () => {
      await withRegisteredReviewLoop(async ({ context, workspace }, session) => {
        expect(await replayAnswerAndNewFolders({ context, workspace, run: session.id, visit: "002-review-1" })).toEqual({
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

        const answer = await answerFrame(JSON.stringify({ id: "r1", type: "test.replay", run, visit: "002-review-1", permission: "acceptEdits" }), restarted);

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

        const answer = await answerFrame(JSON.stringify({ id: "r1", type: "test.replay", run, visit: "009-nope-1", permission: "acceptEdits" }), context);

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
      await withRememberedSetup(async (setup) => {
        const { testRuns } = setup.context;
        const { oldFolder, run, folder } = await replayedReviewLoop(setup);
        const { status, visits } = testRuns.get(run)?.state() ?? { status: undefined, visits: [] };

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
      await withRememberedSetup(async (setup) => {
        const { oldFolder, folder } = await replayedReviewLoop(setup);
        const producedOf = async (runFolder: string) => (await readVisitRecord(visitFolderOf(runFolder, "001-write-1")))?.produced;
        const oldDraft = readFileSync((await producedOf(oldFolder))?.draft ?? "", "utf8");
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
      await withRememberedSetup(async (setup) => {
        const { context, collectionDir } = setup;
        const { folder } = await replayedReviewLoop(setup);
        const { context: restarted } = contextOver(collectionDir, context.runEnv);

        const { visits } = pastRun.parse(resultFrame.parse(await answerFrame(JSON.stringify({ id: "r2", type: "test.read", run: folder }), restarted)).result);

        expect(visits.map(({ id, report }) => ({ id, outcome: report?.outcome ?? null }))).toEqual([{ id: "001-write-1", outcome: "success" }, { id: "002-review-1", outcome: null }]);
      });
    },
    10_000,
  );

  it(
    "leaves every file of the old run folder byte for byte the same after replaying from 002-review-1",
    async () => {
      await withRememberedSetup(async ({ context, workspace }) => {
        const oldFolder = startedFolderOf(await startReviewLoop(workspace, context));
        settleRunOnDisk(oldFolder);
        const filesBefore = filesUnder(oldFolder);

        await answerFrame(JSON.stringify({ id: "r1", type: "test.replay", run: oldFolder, visit: "002-review-1", permission: "acceptEdits" }), context);
        await allRunsIdle(context);

        expect(filesUnder(oldFolder)).toEqual(filesBefore);
      });
    },
    10_000,
  );

  it(
    "answers two different folders beside the old run for two replays from 002-review-1",
    async () => {
      await withRememberedSetup(async ({ context, workspace }) => {
        const oldFolder = startedFolderOf(await startReviewLoop(workspace, context));
        settleRunOnDisk(oldFolder);
        const replayFrame = JSON.stringify({ id: "r1", type: "test.replay", run: oldFolder, visit: "002-review-1", permission: "acceptEdits" });

        const first = startedRunOf(await answerFrame(replayFrame, context)).folder;
        const second = startedRunOf(await answerFrame(replayFrame, context)).folder;

        expect({ differ: first !== second, parents: [dirname(first), dirname(second)] }).toEqual({
          differ: true,
          parents: [dirname(oldFolder), dirname(oldFolder)],
        });
      });
    },
    10_000,
  );

  it(
    "records replayOf the old run folder and 002-review-1 in the new run's run.json",
    async () => {
      await withRememberedSetup(async (setup) => {
        const { oldFolder, folder } = await replayedReviewLoop(setup);

        expect(replaySource.parse(await readRunSummary(folder)).replayOf).toEqual({ run: oldFolder, visit: "002-review-1" });
      });
    },
    10_000,
  );

  it(
    "snapshots the edited draft-writer.md into the replayed run while the old run's snapshot keeps the original text",
    async () => {
      await withRememberedSetup(async (setup) => {
        const { collectionDir } = setup;
        const agentPath = join("review-loop", "agents", "draft-writer.md");
        const oldFolder = startedFolderOf(await startReviewLoop(setup.workspace, setup.context));
        const originalText = readFileSync(join(collectionDir, agentPath), "utf8");
        const editedText = `${originalText}\nWrite in haiku.\n`;

        settleRunOnDisk(oldFolder);
        writeFileSync(join(collectionDir, agentPath), editedText);

        const { folder } = startedRunOf(await answerFrame(JSON.stringify({ id: "r1", type: "test.replay", run: oldFolder, visit: "002-review-1", permission: "acceptEdits" }), setup.context));
        await allRunsIdle(setup.context);
        const snapshotText = (runFolder: string) => readFileSync(join(runFolder, SNAPSHOT_FOLDER, agentPath), "utf8");

        expect({ replayed: snapshotText(folder), old: snapshotText(oldFolder) }).toEqual({ replayed: editedText, old: originalText });
      });
    },
    10_000,
  );

  it(
    "answers a new run beside the old folder for test.replay from 002-review-1 of a run a restart left stopped",
    async () => {
      await withRememberedSetup(async ({ context, collectionDir, workspace }) => {
        const oldFolder = startedFolderOf(await startReviewLoop(workspace, context));
        const { context: restarted } = contextOver(collectionDir, context.runEnv);

        const { folder } = startedRunOf(await answerFrame(JSON.stringify({ id: "r1", type: "test.replay", run: oldFolder, visit: "002-review-1", permission: "acceptEdits" }), restarted));
        await allRunsIdle(restarted);

        expect({ besideOldFolder: dirname(folder) === dirname(oldFolder), differs: folder !== oldFolder }).toEqual({ besideOldFolder: true, differs: true });
      });
    },
    10_000,
  );

  it(
    "refuses test.replay from 002-review-1 with the EACCES of 001-write-1's unreadable outputs folder and leaves no new run folder",
    async () => {
      await withRememberedSetup(async ({ context, workspace }) => {
        const run = startedFolderOf(await startReviewLoop(workspace, context));
        settleRunOnDisk(run);

        expect(await replayWithUnreadableOutputs({ context, workspace, run, visit: "002-review-1" })).toEqual({
          answer: { id: "r1", type: "refused", reason: expect.stringContaining("EACCES") },
          newFolders: [],
        });
      });
    },
    10_000,
  );

  it(
    "refuses test.replay from 003-write-2 with the EACCES of 001-write-1 and leaves no new run folder after 002-review-1's slower copy finishes",
    async () => {
      await withRememberedSetup(async ({ context, collectionDir, workspace }) => {
        const { run, folder } = startedRunOf(await startReviewLoop(workspace, context));
        const session = context.testRuns.get(run);
        await session?.report("002-review-1", { outcome: "changes_requested", produced: { review_feedback: "Shorter." } });
        await allRunsIdle(context);
        mkdirSync(join(folder, "visits", "002-review-1", "bulk"));
        for (let index = 0; index < 10000; index++) writeFileSync(join(folder, "visits", "002-review-1", "bulk", `${index}.txt`), "x");
        settleRunOnDisk(folder);
        const { context: restarted } = contextOver(collectionDir, context.runEnv);

        expect(await replayWithUnreadableOutputs({ context: restarted, workspace, run: folder, visit: "003-write-2", settleMs: 500 })).toEqual({
          answer: { id: "r1", type: "refused", reason: expect.stringContaining("EACCES") },
          newFolders: [],
        });
      });
    },
    10_000,
  );

  it(
    "starts the replayed 001-write-1 agent with '--permission-mode acceptEdits' when replaying from 001-write-1",
    async () => {
      await withRememberedSetup(async (setup) => {
        const { folder } = await replayedReviewLoop(setup, "001-write-1");

        expect(readFileSync(join(folder, "visits", "001-write-1", "outputs", "draft.md"), "utf8")).toEqual(expect.stringContaining("--permission-mode acceptEdits"));
      }, WRITES_ITS_PROMPT);
    },
    10_000,
  );

  it(
    "starts the replayed 001-write-1 agent with '--dangerously-skip-permissions' when replaying from 001-write-1 with permission bypass",
    async () => {
      await withRememberedSetup(async (setup) => {
        const { folder } = await replayedReviewLoop(setup, "001-write-1", "bypass");

        expect(readFileSync(join(folder, "visits", "001-write-1", "outputs", "draft.md"), "utf8")).toEqual(expect.stringContaining("--dangerously-skip-permissions"));
      }, WRITES_ITS_PROMPT);
    },
    10_000,
  );

  it(
    "refuses test.replay from 001-write-1 of a review-loop run whose write agent is still running, with 'cancel run <run> before replaying from it', and creates no run folder",
    async () => {
      await withTestRunSetup(SLEEPS_THEN_WRITES, async (setup) => {
        const { context, workspace } = setup;
        const session = await startReviewLoopOnTides(setup);

        context.testRuns.set(session.id, session);

        try {
          await untilAgentSpeaks(setup);
          expect(await replayAnswerAndNewFolders({ context, workspace, run: session.id, visit: "001-write-1" })).toEqual({
            answer: { id: "r1", type: "refused", reason: `cancel run ${session.id} before replaying from it` },
            newFolders: [],
          });
        } finally {
          await session.cancel();
          await session.idle();
        }
      });
    },
    10_000,
  );

  it(
    "carries the old run's start items, the topic tides, into the replayed run's run.json",
    async () => {
      await withRememberedSetup(async (setup) => {
        const { oldFolder, folder } = await replayedReviewLoop(setup);
        const startItemsOf = async (runFolder: string) => (await readRunSummary(runFolder)).startItems;

        expect({ replayed: await startItemsOf(folder), old: await startItemsOf(oldFolder) }).toEqual({
          replayed: await startItemsOf(oldFolder),
          old: { topic: expect.objectContaining({ ref: "tides" }) },
        });
      });
    },
    10_000,
  );
});
