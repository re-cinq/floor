import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { answerFrame, type StudioContext } from "./requests.js";
import { MOCKABLE_REVIEW_COLLECTION } from "./test-run.fixtures.js";
import { withRegisteredReviewLoop, type TestRunSetup } from "./test-run-session.fixtures.js";
import type { TestRunSession } from "./test-run-session.js";

type HarnessName = "claude" | "codex";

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

type Reply = string | { exitCode: number; stderr: string };

function installHarness(setup: Pick<TestRunSetup, "context">, name: HarnessName, replies: Reply[]): { bin: string; spool: string } {
  const scratch = scratchOf(setup);
  const bin = join(scratch, `${name}-bin`);
  const spool = join(scratch, `${name}-spool`);
  const lastIndex = replies.length - 1;
  const deliver = name === "claude" ? 'cat "$reply"' : 'cp "$reply" "$out"';

  mkdirSync(bin);
  mkdirSync(spool);
  replies.forEach((reply, index) => writeReply(spool, index === lastIndex ? "last" : String(index + 1), name, reply));
  writeFileSync(
    join(bin, name),
    `#!/bin/sh
PATH=/usr/bin:/bin:$PATH
spool=${spool}
count=$(cat "$spool/count" 2>/dev/null || echo 0)
count=$((count + 1))
echo $count > "$spool/count"
pwd > "$spool/pwd-$count"
printf '%s' "$*" > "$spool/argv-$count"
while [ $# -gt 0 ]; do
  [ "$1" = "--output-last-message" ] && out="$2"
  shift
done
reply="$spool/reply-$count"
[ -f "$reply" ] || reply="$spool/reply-last"
if [ -f "$reply.code" ]; then
  cat "$reply.stderr" >&2
  exit $(cat "$reply.code")
fi
${deliver}
`,
    { mode: 0o755 },
  );

  return { bin, spool };
}

function writeReply(spool: string, suffix: string, name: HarnessName, reply: Reply): void {
  const file = join(spool, `reply-${suffix}`);

  if (typeof reply !== "string") {
    writeFileSync(file, "");
    writeFileSync(`${file}.code`, String(reply.exitCode));
    writeFileSync(`${file}.stderr`, reply.stderr);

    return;
  }

  writeFileSync(file, name === "claude" ? `${JSON.stringify({ type: "result", result: reply })}\n` : reply);
}

function installUnrunnableClaude(setup: Pick<TestRunSetup, "context">): string {
  const bin = join(scratchOf(setup), "unrunnable-bin");

  mkdirSync(bin);
  writeFileSync(join(bin, "claude"), "#!/nonexistent\n", { mode: 0o755 });

  return bin;
}

function scratchOf({ context }: Pick<TestRunSetup, "context">): string {
  const [bin = ""] = (context.runEnv?.PATH ?? "").split(delimiter);

  return dirname(bin);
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

  it("is refused with could not start claude when the claude file on PATH has a missing interpreter", async () => {
    await withMockableReviewLoop(async (setup, session) => {
      const frame = await mockOf(onPath(setup.context, installUnrunnableClaude(setup)), session, WAITING_VISIT, "changes_requested");

      expect(frame).toEqual(refusedWith("could not start claude: spawn claude ENOENT"));
    });
  });
});
