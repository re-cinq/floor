// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { TestRunControls } from "./use-test-run";
import { useVisitAnswer } from "./use-visit-answer";

const never = () => new Promise<never>(() => undefined);

const controlsReading = (readVisit: TestRunControls["readVisit"]): TestRunControls => ({
  read: never,
  readVisit,
  report: never,
  sendEvent: never,
  mockHarness: never,
  mockAnswer: never,
  openFolder: never,
  openFile: never,
  listFolder: never,
  cancel: never,
  replay: never,
  earlierAnswers: never,
  follow: () => () => undefined,
  turns: () => () => undefined,
  floorConnection: never,
  postToFloor: never,
  storeBlob: never,
  reopened: () => () => undefined,
});

describe("useVisitAnswer", () => {
  it("reads no visit when no row is selected", () => {
    const reads: string[] = [];
    const controls = controlsReading((run, visit) => {
      reads.push(`${run}/${visit}`);

      return never();
    });

    renderHook(() => useVisitAnswer(controls, "r1", undefined));

    expect(reads).toEqual([]);
  });

  it("appends a pushed turn with a higher seq and skips a replayed one", async () => {
    const eventOf = (text: string) => JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text }] } });
    const first = { stream: "stdout" as const, text: eventOf("first turn") };
    const second = { stream: "stdout" as const, text: eventOf("second turn") };
    let push: (frame: { run: string; visit: string; seq: number; line: string }) => void = () => undefined;
    const controls = {
      ...controlsReading(() => Promise.resolve({ visit: "v1", given: [], answerActions: [], transcript: [first], lastTurnSeq: 1 })),
      turns: (listener: typeof push) => {
        push = listener;

        return () => undefined;
      },
    };

    const { result } = renderHook(() => useVisitAnswer(controls, "r1", { id: "v1", report: undefined }));
    await waitFor(() => {
      if (!result.current) throw new Error("the visit is not read yet");
    });

    const transcriptNow = () => {
      const answer = result.current;

      return answer && "detail" in answer ? answer.detail.transcript : undefined;
    };

    act(() => push({ run: "r1", visit: "v1", seq: 1, line: first.text }));
    const afterReplay = transcriptNow();
    act(() => push({ run: "r1", visit: "v1", seq: 2, line: second.text }));

    expect({ afterReplay, afterNewTurn: transcriptNow() }).toEqual({ afterReplay: [first], afterNewTurn: [first, second] });
  });
});
