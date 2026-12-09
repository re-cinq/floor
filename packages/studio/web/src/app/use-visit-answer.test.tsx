// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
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
  listFolder: never,
  cancel: never,
  replay: never,
  earlierAnswers: never,
  follow: () => () => undefined,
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
});
