// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { EarlierAnswers } from "@/socket/studio-connection";
import type { TestRunControls } from "./use-test-run";
import { useEarlierAnswers } from "./use-earlier-answers";

const answersOfA: EarlierAnswers = [{ run: "r1", folder: "/runs/a", visit: "001-a-1", iteration: 1, reportedAt: "2026-12-05T10:00:00.000Z", outcome: "success", produced: {} }];

const never = () => new Promise<never>(() => undefined);

const controlsOver = (earlierAnswers: TestRunControls["earlierAnswers"]): TestRunControls => ({
  read: never,
  readVisit: never,
  report: never,
  sendEvent: never,
  mockHarness: never,
  mockAnswer: never,
  openFolder: never,
  openFile: never,
  listFolder: never,
  cancel: never,
  replay: never,
  earlierAnswers,
  follow: () => () => undefined,
  turns: () => () => undefined,
  floorConnection: never,
  postToFloor: never,
  storeBlob: never,
  reopened: () => () => undefined,
});

describe("useEarlierAnswers", () => {
  it("returns [] after rerender with node B while node B's answers are still pending", async () => {
    const controls = controlsOver((line, node) => (`${line}/${node}` === "review-loop/a" ? Promise.resolve(answersOfA) : never()));
    const { result, rerender } = renderHook(({ node }) => useEarlierAnswers(controls, "review-loop", node), { initialProps: { node: "a" } });
    await waitFor(() => {
      if (result.current.length === 0) throw new Error("answers of node a not loaded");
    });

    rerender({ node: "b" });

    expect(result.current).toEqual([]);
  });
});
