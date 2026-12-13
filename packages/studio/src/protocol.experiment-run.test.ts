import { describe, expect, it } from "vitest";
import { requestSchema, serverFrameSchema } from "./protocol.js";

describe("experiment run frames", () => {
  const progress = { experiment_id: "e", state: "running", version: "v1", cells: [{ task: "t-1", arm: "a", replicate: 1, state: "waiting" }], spent_usd: 0, uncosted: 0 };

  it("reads experiment.start with and without rerun_errors", () => {
    const start = { id: "r1", type: "experiment.start", experiment_id: "e", permission: "bypass" };

    expect([start, { ...start, rerun_errors: true }].map((asked) => requestSchema.safeParse(asked).success)).toEqual([true, true]);
  });

  it("refuses an experiment.start permission it does not know", () => {
    expect(requestSchema.safeParse({ id: "r1", type: "experiment.start", experiment_id: "e", permission: "yolo" }).success).toBe(false);
  });

  it("reads experiment.cancel and experiment.progress requests", () => {
    expect(["experiment.cancel", "experiment.progress"].map((type) => requestSchema.safeParse({ id: "r", type, experiment_id: "e" }).success)).toEqual([true, true]);
  });

  it("reads an experiment.progress push", () => {
    const frame = { type: "experiment.progress", progress };

    expect(serverFrameSchema.parse(frame)).toEqual(frame);
  });
});
