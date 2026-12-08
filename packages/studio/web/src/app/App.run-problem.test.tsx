// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { waitFor, within } from "@testing-library/react";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { REVIEW_LOOP_COLLECTION } from "../../../src/backend/test-run.fixtures";
import { closeStudios } from "./app-page.fixtures";
import { startSocketRelay } from "./socket-relay.fixtures";
import { addressKey, findRunHeader, findWaitingReview, REPLAY_REFUSAL, secondClientOf, startReviewLoop, withRefusedReplay, withScratchWorkspace } from "./test-run-page.fixtures";
import type { TestReadResult } from "../socket/studio-connection";

afterEach(closeStudios);

const PROBLEM = "Could not read run r1: fetch failed";
const OTHER_PROBLEM = "Could not read run r2: timed out";
const SEPARATE_RENDERS_MS = 50;

type ChangeRunState = (run: string, changes: Partial<TestReadResult>) => void;

interface WaitingRun {
  run: string;
  changeRunState: ChangeRunState;
}

async function withWaitingRun(body: (waitingRun: WaitingRun) => Promise<void>): Promise<void> {
  const relay = await startSocketRelay();

  try {
    await withScratchWorkspace(
      WRITES_DRAFT,
      async (workspace, opened, studio) => {
        await startReviewLoop(workspace);
        await findWaitingReview();
        const run = addressKey("test") ?? "";
        const { connection } = await secondClientOf(studio);

        try {
          const waiting = await connection.readTest(run);
          const changeRunState: ChangeRunState = (target, changes) => relay.toPage({ type: "test.changed", run: target, state: { ...waiting, ...changes } });

          await body({ run, changeRunState });
        } finally {
          connection.close();
        }
      },
      REVIEW_LOOP_COLLECTION,
      relay.through,
    );
  } finally {
    await relay.close();
  }
}

async function withRefusedReplayRun(body: (waitingRun: WaitingRun) => Promise<void>): Promise<void> {
  const relay = await startSocketRelay();

  try {
    await withRefusedReplay(
      WRITES_DRAFT,
      async (studio) => {
        const run = addressKey("test") ?? "";
        const { connection } = await secondClientOf(studio);

        try {
          const finished = await connection.readTest(run);
          const changeRunState: ChangeRunState = (target, changes) => relay.toPage({ type: "test.changed", run: target, state: { ...finished, ...changes } });
          await within(await findRunHeader()).findByText(new RegExp(REPLAY_REFUSAL));

          await body({ run, changeRunState });
        } finally {
          connection.close();
        }
      },
      relay.through,
    );
  } finally {
    await relay.close();
  }
}

const alertTextsOf = (header: HTMLElement): string[] => within(header).getAllByRole("alert").map((alert) => alert.textContent);

const duplicateKeyErrorsOf = (errors: MockInstance): unknown[] => {
  const { calls } = errors.mock;
  const logged: unknown[] = calls.flat();

  return logged.filter((entry) => String(entry).includes("same key"));
};

describe("App test run header of a run with a replay refusal and a problem", () => {
  it("shows the replay refusal and then the problem as alerts when the run's state carries a problem", async () => {
    await withRefusedReplayRun(async ({ run, changeRunState }) => {
      changeRunState(run, { problem: PROBLEM });
      await within(await findRunHeader()).findByText(PROBLEM);

      expect(alertTextsOf(await findRunHeader())).toEqual([expect.stringContaining(REPLAY_REFUSAL), PROBLEM]);
    });
  }, 20_000);

  it("shows two alerts and logs no duplicate key when the problem is the refusal's own text", async () => {
    await withRefusedReplayRun(async ({ run, changeRunState }) => {
      const refusal = alertTextsOf(await findRunHeader())[0];
      const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);

      try {
        changeRunState(run, { problem: refusal });
        await waitFor(async () => {
          if (alertTextsOf(await findRunHeader()).length !== 2) throw new Error("the problem is not shown beside the refusal yet");
        });

        expect({ alerts: alertTextsOf(await findRunHeader()), duplicateKeyErrors: duplicateKeyErrorsOf(errors) }).toEqual({ alerts: [refusal, refusal], duplicateKeyErrors: [] });
      } finally {
        errors.mockRestore();
      }
    });
  }, 20_000);
});

describe("App test run header of a run followed with a problem", () => {
  it("shows the problem when the run's state carries it", async () => {
    await withWaitingRun(async ({ run, changeRunState }) => {
      changeRunState(run, { problem: PROBLEM });

      expect(await within(await findRunHeader()).findByText(PROBLEM)).toBeTruthy();
    });
  }, 20_000);

  it("hides the problem when a later state of the run has none", async () => {
    await withWaitingRun(async ({ run, changeRunState }) => {
      changeRunState(run, { problem: PROBLEM });
      await within(await findRunHeader()).findByText(PROBLEM);

      changeRunState(run, { problem: undefined });

      await waitFor(async () => expect(within(await findRunHeader()).queryByText(PROBLEM)).toBeNull());
    });
  }, 20_000);

  it("shows no problem when the state with it is of another run", async () => {
    await withWaitingRun(async ({ run, changeRunState }) => {
      const shownTexts: string[] = [];
      const watcher = new MutationObserver(() => shownTexts.push(document.body.textContent));
      watcher.observe(document.body, { childList: true, subtree: true, characterData: true });

      changeRunState("some-other-run", { problem: PROBLEM });
      await new Promise((resolve) => setTimeout(resolve, SEPARATE_RENDERS_MS));
      changeRunState(run, { problem: OTHER_PROBLEM });
      await within(await findRunHeader()).findByText(OTHER_PROBLEM);
      watcher.disconnect();

      expect(shownTexts.filter((text) => text.includes(PROBLEM))).toEqual([]);
    });
  }, 20_000);

  it("shows no problem element when the run's state has none", async () => {
    await withWaitingRun(async () => {
      const header = await findRunHeader();

      expect(within(header).queryByRole("alert")).toBeNull();
    });
  }, 20_000);
});
