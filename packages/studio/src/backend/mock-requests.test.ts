import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installHarness, scratchOf } from "./mock-harness.fixtures.js";
import { answerFrame, type StudioContext } from "./requests.js";
import { MOCKABLE_REVIEW_COLLECTION } from "./test-run.fixtures.js";
import { withRegisteredReviewLoop, type TestRunSetup } from "./test-run-session.fixtures.js";
import type { TestRunSession } from "./test-run-session.js";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const WAITING_VISIT = "002-review-1";
const GOOD_REPLY = JSON.stringify({
  produced: { review_mode: "whole_diff", review_feedback: "Looks fine.", undeclared: "dropped" },
  files: { evidence: '{"ok":true}' },
});
const MOCKED_RESULT = {
  id: "m1",
  type: "result",
  result: { outcome: "changes_requested", produced: { review_mode: "whole_diff", review_feedback: "Looks fine." }, files: { evidence: '{"ok":true}' } },
};
const BAD_MODE_REPLY = JSON.stringify({ produced: { review_mode: "per_file" }, files: { evidence: '{"ok":true}' } });

function installUnrunnableClaude(setup: Pick<TestRunSetup, "context">): string {
  const bin = join(scratchOf(setup), "unrunnable-bin");

  mkdirSync(bin);
  writeFileSync(join(bin, "claude"), "#!/nonexistent\n", { mode: 0o755 });

  return bin;
}

function emptyFolder(setup: Pick<TestRunSetup, "context">): string {
  const folder = join(scratchOf(setup), "empty-bin");

  mkdirSync(folder);

  return folder;
}

function onPath(context: StudioContext, folder: string): StudioContext {
  return { ...context, runEnv: { PATH: folder } };
}

function mockOf(context: StudioContext, session: TestRunSession, visit: string, outcome: string) {
  return answerFrame(JSON.stringify({ id: "m1", type: "test.mock", run: session.id, visit, outcome }), context);
}

function refusedWith(reason: string) {
  return { id: "m1", type: "refused", reason };
}

function withMockableReviewLoop(body: (setup: TestRunSetup, session: TestRunSession) => Promise<void>): Promise<void> {
  return withRegisteredReviewLoop(body, MOCKABLE_REVIEW_COLLECTION);
}

describe("mock.harness", () => {
  it("answers harness null when PATH holds neither claude nor codex", async () => {
    await withMockableReviewLoop(async (setup) => {
      const frame = await answerFrame(JSON.stringify({ id: "h1", type: "mock.harness" }), onPath(setup.context, emptyFolder(setup)));

      expect(frame).toEqual({ id: "h1", type: "result", result: { harness: null } });
    });
  });

  it("answers harness codex from the process PATH when the run environment has no PATH", async () => {
    await withMockableReviewLoop(async (setup) => {
      const { bin } = installHarness(setup, "codex", [GOOD_REPLY]);

      vi.stubEnv("PATH", bin);
      const frame = await answerFrame(JSON.stringify({ id: "h1", type: "mock.harness" }), { ...setup.context, runEnv: {} });

      expect(frame).toEqual({ id: "h1", type: "result", result: { harness: "codex" } });
    });
  });

  it("answers harness null when neither the run environment nor the process has a PATH", async () => {
    await withMockableReviewLoop(async (setup) => {
      vi.stubEnv("PATH", undefined);
      const frame = await answerFrame(JSON.stringify({ id: "h1", type: "mock.harness" }), { ...setup.context, runEnv: {} });

      expect(frame).toEqual({ id: "h1", type: "result", result: { harness: null } });
    });
  });

  it("answers harness codex when PATH holds only codex", async () => {
    await withMockableReviewLoop(async (setup) => {
      const { bin } = installHarness(setup, "codex", [GOOD_REPLY]);
      const frame = await answerFrame(JSON.stringify({ id: "h1", type: "mock.harness" }), onPath(setup.context, bin));

      expect(frame).toEqual({ id: "h1", type: "result", result: { harness: "codex" } });
    });
  });
});

describe("test.mock", () => {
  it("is refused with no claude or codex on PATH", async () => {
    await withMockableReviewLoop(async (setup, session) => {
      const frame = await mockOf(onPath(setup.context, emptyFolder(setup)), session, WAITING_VISIT, "changes_requested");

      expect(frame).toEqual(refusedWith("no claude or codex on PATH"));
    });
  });

  it("is refused for 001-write-1, which is not waiting", async () => {
    await withMockableReviewLoop(async (setup, session) => {
      const { bin } = installHarness(setup, "claude", [GOOD_REPLY]);

      expect(await mockOf(onPath(setup.context, bin), session, "001-write-1", "success")).toEqual(refusedWith("001-write-1 is not waiting"));
    });
  });

  it("is refused for outcome shipped, which the reviewer does not report", async () => {
    await withMockableReviewLoop(async (setup, session) => {
      const { bin } = installHarness(setup, "claude", [GOOD_REPLY]);

      expect(await mockOf(onPath(setup.context, bin), session, WAITING_VISIT, "shipped")).toEqual(refusedWith("the station reports no outcome shipped"));
    });
  });

  it("answers the second reply when claude first replies with text that is not JSON", async () => {
    await withMockableReviewLoop(async (setup, session) => {
      const { bin } = installHarness(setup, "claude", ["I cannot say.", GOOD_REPLY]);
      const frame = await mockOf(onPath(setup.context, bin), session, WAITING_VISIT, "changes_requested");

      expect(frame).toEqual(MOCKED_RESULT);
    });
  });

  it("is refused naming review_mode when both replies put per_file in it", async () => {
    await withMockableReviewLoop(async (setup, session) => {
      const { bin } = installHarness(setup, "claude", [BAD_MODE_REPLY]);
      const frame = await mockOf(onPath(setup.context, bin), session, WAITING_VISIT, "changes_requested");

      expect(frame).toEqual(refusedWith("review_mode cannot be per_file: allowed links_only, whole_diff"));
    });
  });

  it("asks the second time with the first refusal in the prompt", async () => {
    await withMockableReviewLoop(async (setup, session) => {
      const { bin, spool } = installHarness(setup, "claude", [BAD_MODE_REPLY, GOOD_REPLY]);

      await mockOf(onPath(setup.context, bin), session, WAITING_VISIT, "changes_requested");

      expect(readFileSync(join(spool, "argv-2"), "utf8")).toContain("review_mode cannot be per_file: allowed links_only, whole_diff");
    });
  });

  it("removes the scratch folder claude ran in after a good reply", async () => {
    await withMockableReviewLoop(async (setup, session) => {
      const { bin, spool } = installHarness(setup, "claude", [GOOD_REPLY]);

      await mockOf(onPath(setup.context, bin), session, WAITING_VISIT, "changes_requested");

      expect(existsSync(readFileSync(join(spool, "pwd-1"), "utf8").trim())).toBe(false);
    });
  });

  it("removes the scratch folder claude ran in after two bad replies", async () => {
    await withMockableReviewLoop(async (setup, session) => {
      const { bin, spool } = installHarness(setup, "claude", [BAD_MODE_REPLY]);

      await mockOf(onPath(setup.context, bin), session, WAITING_VISIT, "changes_requested");

      expect(existsSync(readFileSync(join(spool, "pwd-2"), "utf8").trim())).toBe(false);
    });
  });

  it("answers codex's reply with the undeclared field dropped", async () => {
    await withMockableReviewLoop(async (setup, session) => {
      const { bin } = installHarness(setup, "codex", [GOOD_REPLY]);
      const frame = await mockOf(onPath(setup.context, bin), session, WAITING_VISIT, "changes_requested");

      expect(frame).toEqual(MOCKED_RESULT);
    });
  });

  it("is refused with the exit code and stderr when claude exits 1 printing not logged in, without a retry", async () => {
    await withMockableReviewLoop(async (setup, session) => {
      const { bin, spool } = installHarness(setup, "claude", [{ exitCode: 1, stderr: "not logged in" }]);
      const frame = await mockOf(onPath(setup.context, bin), session, WAITING_VISIT, "changes_requested");

      expect({ frame, retried: existsSync(join(spool, "argv-2")) }).toEqual({ frame: refusedWith("claude ended with exit code 1: not logged in"), retried: false });
    });
  });

  it("is refused with codex wrote no reply when codex exits 0 without a reply file, without a retry", async () => {
    await withMockableReviewLoop(async (setup, session) => {
      const { bin, spool } = installHarness(setup, "codex", [{ exitCode: 0, stderr: "" }]);
      const frame = await mockOf(onPath(setup.context, bin), session, WAITING_VISIT, "changes_requested");

      expect({ frame, retried: existsSync(join(spool, "argv-2")) }).toEqual({ frame: refusedWith("codex wrote no reply"), retried: false });
    });
  });

  it("is refused with claude gave no reply when claude exits 0 printing no result line, without a retry", async () => {
    await withMockableReviewLoop(async (setup, session) => {
      const { bin, spool } = installHarness(setup, "claude", [{ exitCode: 0, stderr: "" }]);
      const frame = await mockOf(onPath(setup.context, bin), session, WAITING_VISIT, "changes_requested");

      expect({ frame, retried: existsSync(join(spool, "argv-2")) }).toEqual({ frame: refusedWith("claude gave no reply"), retried: false });
    });
  });

  it("is refused with could not start claude when the claude file on PATH has a missing interpreter", async () => {
    await withMockableReviewLoop(async (setup, session) => {
      const frame = await mockOf(onPath(setup.context, installUnrunnableClaude(setup)), session, WAITING_VISIT, "changes_requested");

      expect(frame).toEqual(refusedWith("could not start claude: spawn claude ENOENT"));
    });
  });

  it("is refused with claude did not answer within 120 s when claude sleeps past the timeout", async () => {
    await withMockableReviewLoop(async (setup, session) => {
      const scratch = scratchOf(setup);
      const bin = join(scratch, "sleeping-bin");
      const started = join(scratch, "started");

      mkdirSync(bin);
      writeFileSync(join(bin, "claude"), `#!/bin/sh\n/bin/touch ${started}\nexec /bin/sleep 600\n`, { mode: 0o755 });
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const pending = mockOf(onPath(setup.context, bin), session, WAITING_VISIT, "changes_requested");

      await vi.waitFor(() => {
        if (!existsSync(started)) throw new Error("claude has not started yet");
      }, { timeout: 10_000, interval: 20 });
      await vi.advanceTimersByTimeAsync(120_000);

      expect(await pending).toEqual(refusedWith("claude did not answer within 120 s"));
    });
  });
});
