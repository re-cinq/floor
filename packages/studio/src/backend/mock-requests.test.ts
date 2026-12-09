import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TestRunState } from "../test-run/test-run-state.js";
import { postJson, startFloorIn } from "./embedded-floor.fixtures.js";
import { accessOf, openVisitOf } from "./floor-visit-detail.fixtures.js";
import { installHarness, scratchOf } from "./mock-harness.fixtures.js";
import { PAST_STARTED_AT, stoppedReviewLoopRun, withPastRunSetup } from "./past-run.fixtures.js";
import { answerFrame, type StudioContext } from "./requests.js";
import { fakeClaudeScratch } from "./studio.fixtures.js";
import { SERVICE_LINE_COLLECTION } from "./test-run.fixtures.js";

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

describe("test.mock of a followed floor run", () => {
  it("sends a prompt over 128 KiB to claude on stdin and answers success when the station description is 130 KiB", async () => {
    const description = "d".repeat(130 * 1024);
    const stateFolder = mkdtempSync(join(tmpdir(), "floor-mock-state-"));
    const floor = await startFloorIn(stateFolder);
    const reply = JSON.stringify({ type: "result", result: JSON.stringify({ produced: {} }) });
    const claude = `#!/usr/bin/env node\nconst fs = require("node:fs");\nfs.writeFileSync(__filename + ".stdin", fs.readFileSync(0, "utf8"));\nconsole.log(${JSON.stringify(reply)});\n`;
    const { scratch, runEnv } = fakeClaudeScratch("floor-mock-claude-", claude);
    const collection = SERVICE_LINE_COLLECTION.map((file) => ({ ...file, text: file.text.replace("A worker of yours builds the digest.", description) }));

    try {
      await withPastRunSetup(async (past) => {
        await postJson(floor, "/stations", { id: "builder", kind: "service", outcomes: ["success", "failed"], needs: [], produces: [] });
        await postJson(floor, "/assembly-lines", {
          id: "service-line",
          entry: "build",
          exit: "done",
          fail: "stopped",
          args: {},
          nodes: [{ id: "build", station: "builder" }, { id: "done" }, { id: "stopped" }],
          edges: [{ from: "build", to: "done", on: "success" }, { from: "build", to: "stopped", on: "failed" }],
        });
        const started = await postJson<{ run: { id: string } }>(floor, "/assembly-lines/service-line/start", { startItems: {} });
        const run = started.run.id;
        const visit = await openVisitOf(floor, run);
        const state: TestRunState = {
          folder: past.workspace,
          lineId: "service-line",
          status: "waiting",
          visits: [{ id: visit.id, nodeId: "build", iteration: 1, station: "builder", report: null, kind: "service", needs: {}, openedAt: PAST_STARTED_AT }],
          actions: { [visit.id]: [] },
        };
        const context: StudioContext = { ...past.context, runEnv, floorRuns: new Map([[run, { state, floor: accessOf(floor), stop: () => undefined, startedAt: PAST_STARTED_AT }]]) };

        const frame = await mockOf(context, run, visit.id, "success");

        const stdinHasDescription = readFileSync(join(scratch, "bin", "claude.stdin"), "utf8").includes(description);

        expect({ frame, stdinHasDescription }).toEqual({
          frame: { id: "m1", type: "result", result: { outcome: "success", produced: {}, files: {} } },
          stdinHasDescription: true,
        });
      }, collection);
    } finally {
      await floor.stop();
      [stateFolder, scratch].forEach((folder) => rmSync(folder, { recursive: true, force: true }));
    }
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
