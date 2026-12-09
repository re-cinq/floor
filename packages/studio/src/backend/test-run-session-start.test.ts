import { chmodSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ESCAPING_WRITER_COLLECTION, NOTES_WRITER_COLLECTION } from "./test-run.fixtures.js";
import { LINKS_ITS_DRAFT, LINKS_ITS_NOTES_FOLDER, LOCKS_ITS_VISIT_FOLDER, SLEEPS_THEN_WRITES, WRITES_DRAFT } from "./fake-agents.fixtures.js";
import { addFileTooDeepToSnapshot, endOf, idleOrMessage, refusalOf, RUN_FOLDER, startReviewLoopOnTides, untilAgentSpeaks, withTestRunSetup } from "./test-run-session.fixtures.js";

describe("startTestRun", () => {
  it("fails 001-write-1 with '\"draft\": ../../escape.md leaves the run folder' and settles review-loop as failed when the agent cannot be started", async () => {
    await withTestRunSetup(
      WRITES_DRAFT,
      async (setup) => {
        const session = await startReviewLoopOnTides(setup);

        const idled = await idleOrMessage(session);

        expect({ idled, ...endOf(session) }).toEqual({
          idled: "idle",
          status: "settled",
          ending: { outcome: "failed", reason: 'AssemblyLine review-loop: node "write" reported "failed"' },
          visits: [["001-write-1", { outcome: "failed", error: '"draft": ../../escape.md leaves the run folder' }]],
        });
      },
      ESCAPING_WRITER_COLLECTION,
    );
  }, 10_000);

  it("fails 001-write-1 and copies nothing when the agent leaves its draft.md as a link", async () => {
    await withTestRunSetup(LINKS_ITS_DRAFT, async (setup) => {
      const session = await startReviewLoopOnTides(setup);

      await idleOrMessage(session);

      expect({ ...endOf(session), copied: existsSync(join(setup.workspace, RUN_FOLDER, "visits", "001-write-1", "outputs", "draft.md")) }).toEqual({
        status: "settled",
        ending: { outcome: "failed", reason: 'AssemblyLine review-loop: node "write" reported "failed"' },
        visits: [["001-write-1", { outcome: "failed", error: "draft: draft.md is a link, and an output must be a file the agent wrote" }]],
        copied: false,
      });
    });
  }, 10_000);

  it("fails 001-write-1 and copies nothing when the agent leaves notes as a link to a folder holding draft.md", async () => {
    await withTestRunSetup(
      LINKS_ITS_NOTES_FOLDER,
      async (setup) => {
        const session = await startReviewLoopOnTides(setup);

        await idleOrMessage(session);

        expect({ ...endOf(session), copied: existsSync(join(setup.workspace, RUN_FOLDER, "visits", "001-write-1", "outputs", "notes", "draft.md")) }).toEqual({
          status: "settled",
          ending: { outcome: "failed", reason: 'AssemblyLine review-loop: node "write" reported "failed"' },
          visits: [["001-write-1", { outcome: "failed", error: "draft: notes/draft.md leads through a link, and an output must be a file the agent wrote" }]],
          copied: false,
        });
      },
      NOTES_WRITER_COLLECTION,
    );
  }, 10_000);

  it.skipIf(process.getuid?.() === 0)(
    "settles review-loop with outcome error and the EACCES message when the transcript of 001-write-1 cannot be written",
    async () => {
      await withTestRunSetup(LOCKS_ITS_VISIT_FOLDER, async (setup) => {
        const visitFolder = join(setup.workspace, RUN_FOLDER, "visits", "001-write-1");

        try {
          const session = await startReviewLoopOnTides(setup);

          const idled = await idleOrMessage(session);

          expect({ idled, ...endOf(session) }).toMatchObject({
            idled: "idle",
            status: "settled",
            ending: { outcome: "error", reason: expect.stringMatching(/^EACCES: permission denied, open '.*\/visits\/001-write-1\/transcript\.jsonl'$/) },
          });
        } finally {
          chmodSync(visitFolder, 0o755);
        }
      });
    },
    10_000,
  );
});

describe("a start that fails after its run folder is made", () => {
  it("leaves the workspace empty and rejects when the collection cannot be copied after the run folder is made", async () => {
    await withTestRunSetup(WRITES_DRAFT, async (setup) => {
      addFileTooDeepToSnapshot(setup);

      const error = await startReviewLoopOnTides(setup).then(() => "started", (cause: Error) => cause.message.slice(0, 27));

      expect({ error, entries: readdirSync(setup.workspace) }).toEqual({ error: "ENAMETOOLONG: name too long", entries: [] });
    });
  });
});

describe("two starts in the same second", () => {
  it("starts two review-loop runs at 2026-11-27T14:12:30Z in review-loop-20261127-141230 and review-loop-20261127-141230-2", async () => {
    await withTestRunSetup(WRITES_DRAFT, async (setup) => {
      const first = await startReviewLoopOnTides(setup);
      const second = await startReviewLoopOnTides(setup);

      await Promise.all([first.idle(), second.idle()]);
      await Promise.all([first.cancel(), second.cancel()]);

      expect([first.state().folder, second.state().folder]).toEqual([join(setup.workspace, RUN_FOLDER), join(setup.workspace, `${RUN_FOLDER}-2`)]);
    });
  }, 10_000);
});

describe("cancel", () => {
  it("settles review-loop as cancelled at once when cancelled while 002-review-1 waits, and refuses its later answer", async () => {
    await withTestRunSetup(WRITES_DRAFT, async (setup) => {
      const session = await startReviewLoopOnTides(setup);

      await session.idle();
      await session.cancel();
      const refused = await refusalOf(session, "002-review-1", { outcome: "approved", produced: {} });
      const { ending } = session.state();

      expect({ ...refused, ending }).toEqual({
        refusal: "the run is settled, and a settled run takes no answers",
        status: "settled",
        visits: [
          ["001-write-1", "success"],
          ["002-review-1", null],
        ],
        ending: { outcome: "cancelled" },
      });
    });
  }, 10_000);

  it.each([
    { moment: "while write runs", before: untilAgentSpeaks },
    { moment: "before the write agent's run is known", before: async () => undefined },
  ])("settles review-loop as cancelled with 001-write-1 failed 'the agent run was cancelled' when cancelled $moment", async ({ before }) => {
    await withTestRunSetup(SLEEPS_THEN_WRITES, async (setup) => {
      const session = await startReviewLoopOnTides(setup);

      await before(setup);
      await session.cancel();
      await session.idle();

      expect(endOf(session)).toEqual({
        status: "settled",
        ending: { outcome: "cancelled" },
        visits: [["001-write-1", { outcome: "failed", error: "the agent run was cancelled" }]],
      });
    });
  }, 10_000);

  it("keeps review-loop finished when it is cancelled after 002-review-1 approved", async () => {
    await withTestRunSetup(WRITES_DRAFT, async (setup) => {
      const session = await startReviewLoopOnTides(setup);

      await session.idle();
      await session.report("002-review-1", { outcome: "approved", produced: {} });
      await session.cancel();
      const { status, ending } = session.state();

      expect({ status, ending }).toEqual({ status: "settled", ending: { outcome: "finished" } });
    });
  }, 10_000);
});
