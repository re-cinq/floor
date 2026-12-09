import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installHarness, scratchOf } from "./mock-harness.fixtures.js";
import { stoppedReviewLoopRun, withPastRunSetup } from "./past-run.fixtures.js";
import { answerFrame, type StudioContext } from "./requests.js";

afterEach(() => vi.unstubAllEnvs());

const WAITING_VISIT = "002-review-1";
const REPLY = JSON.stringify({ produced: { review_feedback: "Looks fine." } });

interface MockSetup {
  context: StudioContext;
}

async function withPastReviewLoop(body: (setup: MockSetup, run: string) => Promise<void>): Promise<void> {
  await withPastRunSetup(async (past) => {
    const scratch = mkdtempSync(join(tmpdir(), "floor-mock-requests-"));

    try {
      await body({ context: { ...past.context, runEnv: { PATH: join(scratch, "path") } } }, await stoppedReviewLoopRun(past));
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
}

function emptyFolder(setup: MockSetup): string {
  const folder = join(scratchOf(setup), "empty-bin");

  mkdirSync(folder);

  return folder;
}

function onPath(context: StudioContext, folder: string): StudioContext {
  return { ...context, runEnv: { PATH: folder } };
}

function mockOf(context: StudioContext, run: string, visit: string, outcome: string) {
  return answerFrame(JSON.stringify({ id: "m1", type: "test.mock", run, visit, outcome }), context);
}

function refusedWith(reason: string) {
  return { id: "m1", type: "refused", reason };
}

describe("mock.harness", () => {
  it("answers harness null when PATH holds neither claude nor codex", async () => {
    await withPastReviewLoop(async (setup) => {
      const frame = await answerFrame(JSON.stringify({ id: "h1", type: "mock.harness" }), onPath(setup.context, emptyFolder(setup)));

      expect(frame).toEqual({ id: "h1", type: "result", result: { harness: null } });
    });
  });

  it("answers harness codex from the process PATH when the run environment has no PATH", async () => {
    await withPastReviewLoop(async (setup) => {
      const { bin } = installHarness(setup, "codex", [REPLY]);

      vi.stubEnv("PATH", bin);
      const frame = await answerFrame(JSON.stringify({ id: "h1", type: "mock.harness" }), { ...setup.context, runEnv: {} });

      expect(frame).toEqual({ id: "h1", type: "result", result: { harness: "codex" } });
    });
  });

  it("answers harness null when neither the run environment nor the process has a PATH", async () => {
    await withPastReviewLoop(async (setup) => {
      vi.stubEnv("PATH", undefined);
      const frame = await answerFrame(JSON.stringify({ id: "h1", type: "mock.harness" }), { ...setup.context, runEnv: {} });

      expect(frame).toEqual({ id: "h1", type: "result", result: { harness: null } });
    });
  });

  it("answers harness codex when PATH holds only codex", async () => {
    await withPastReviewLoop(async (setup) => {
      const { bin } = installHarness(setup, "codex", [REPLY]);
      const frame = await answerFrame(JSON.stringify({ id: "h1", type: "mock.harness" }), onPath(setup.context, bin));

      expect(frame).toEqual({ id: "h1", type: "result", result: { harness: "codex" } });
    });
  });
});

describe("test.mock of a past run", () => {
  it("is refused with no claude or codex on PATH", async () => {
    await withPastReviewLoop(async (setup, run) => {
      const frame = await mockOf(onPath(setup.context, emptyFolder(setup)), run, WAITING_VISIT, "changes_requested");

      expect(frame).toEqual(refusedWith("no claude or codex on PATH"));
    });
  });

  it("is refused for 001-write-1, which is not waiting", async () => {
    await withPastReviewLoop(async (setup, run) => {
      const { bin } = installHarness(setup, "claude", [REPLY]);

      expect(await mockOf(onPath(setup.context, bin), run, "001-write-1", "success")).toEqual(refusedWith("001-write-1 is not waiting"));
    });
  });

  it("is refused for 002-review-1, which a stopped run no longer waits on", async () => {
    await withPastReviewLoop(async (setup, run) => {
      const { bin } = installHarness(setup, "claude", [REPLY]);

      expect(await mockOf(onPath(setup.context, bin), run, WAITING_VISIT, "changes_requested")).toEqual(refusedWith("002-review-1 is not waiting"));
    });
  });
});
