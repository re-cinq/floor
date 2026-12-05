import { describe, expect, it } from "vitest";
import { earlierAnswersOf } from "./earlier-answers.js";
import type { VisitRecord } from "./visit-record.js";

const prepared: VisitRecord = {
  id: "v1",
  node: "prepare",
  station: "prep",
  iteration: 1,
  mode: "worker",
  openedAt: "2026-12-05T10:00:00.000Z",
  reportedAt: "2026-12-05T10:01:00.000Z",
  durationMs: 60000,
  outcome: "success",
};

describe("earlierAnswersOf", () => {
  it("lists nothing for a failed visit of the node and a visit of another node", () => {
    const failedPrepare: VisitRecord = { ...prepared, id: "v1", error: "boom" };
    const reviewed: VisitRecord = { ...prepared, id: "v2", node: "review" };
    const runs = [{ run: "run-1", folder: "code-review-20261205-100000", records: [failedPrepare, reviewed] }];

    expect(earlierAnswersOf(runs, "prepare")).toEqual([]);
  });

  it("lists the successful visits of the node from every run, newest reportedAt first", () => {
    const firstFolder = "/tmp/runs/code-review-20261205-100000";
    const secondFolder = "/tmp/runs/code-review-20261205-110000";
    const firstRound: VisitRecord = {
      ...prepared,
      id: "001-prepare-1",
      produced: { test_evidence: `${firstFolder}/visits/001-prepare-1/outputs/evidence.json`, review_mode: "whole_diff" },
    };
    const secondRound: VisitRecord = {
      ...prepared,
      id: "002-prepare-2",
      iteration: 2,
      reportedAt: "2026-12-05T10:20:00.000Z",
      produced: { review_mode: "per_file" },
    };
    const otherRun: VisitRecord = {
      ...prepared,
      id: "001-prepare-1",
      reportedAt: "2026-12-05T11:05:00.000Z",
      produced: { review_mode: "whole_diff" },
    };
    const runs = [
      { run: "run-1", folder: firstFolder, records: [firstRound, secondRound] },
      { run: "run-2", folder: secondFolder, records: [otherRun] },
    ];

    expect(earlierAnswersOf(runs, "prepare")).toEqual([
      {
        run: "run-2",
        folder: secondFolder,
        visit: "001-prepare-1",
        iteration: 1,
        reportedAt: "2026-12-05T11:05:00.000Z",
        outcome: "success",
        produced: { review_mode: "whole_diff" },
      },
      {
        run: "run-1",
        folder: firstFolder,
        visit: "002-prepare-2",
        iteration: 2,
        reportedAt: "2026-12-05T10:20:00.000Z",
        outcome: "success",
        produced: { review_mode: "per_file" },
      },
      {
        run: "run-1",
        folder: firstFolder,
        visit: "001-prepare-1",
        iteration: 1,
        reportedAt: "2026-12-05T10:01:00.000Z",
        outcome: "success",
        produced: { test_evidence: `${firstFolder}/visits/001-prepare-1/outputs/evidence.json`, review_mode: "whole_diff" },
      },
    ]);
  });
});
