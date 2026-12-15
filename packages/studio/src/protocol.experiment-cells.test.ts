import { describe, expect, it } from "vitest";
import { requestSchema, serverFrameSchema } from "./protocol.js";

describe("experiment cell frames", () => {
  const runCell = { id: "r1", type: "experiment.run_cell", experiment_id: "e", task: "t-1", arm: "claude-haiku-5-5", replicate: 1, permission: "acceptEdits" };
  const cell = { task: "t-1", arm: "claude-haiku-5-5", replicate: 1, permission: "acceptEdits", state: "done", fingerprint: { station_version: "a", prompt_sha256: "b", model: "m", cli_version: "1", start_sha: "c" }, outcome: "success", produced: [{ name: "x", found: true }], exit_code: 0, wall_ms: 5, started_at: "2026-01-01T00:00:00Z" };

  it("reads an experiment.run_cell request", () => {
    expect(requestSchema.parse(runCell)).toEqual(runCell);
  });

  it("refuses an experiment.run_cell permission it does not know", () => {
    expect(requestSchema.safeParse({ ...runCell, permission: "yolo" }).success).toBe(false);
  });

  it("reads an experiment.results request with and without a version", () => {
    const request = { id: "r2", type: "experiment.results", experiment_id: "e" };

    expect([request, { ...request, version: "v1" }].map((asked) => requestSchema.safeParse(asked).success)).toEqual([true, true]);
  });

  it("reads an experiment.cell push", () => {
    const frame = { type: "experiment.cell", experiment_id: "e", cell };

    expect(serverFrameSchema.parse(frame)).toEqual(frame);
  });

  it("refuses an experiment.cell push whose cell is still running", () => {
    expect(serverFrameSchema.safeParse({ type: "experiment.cell", experiment_id: "e", cell: { ...cell, state: "running" } }).success).toBe(false);
  });
});

describe("experiment.produced request", () => {
  const asked = { id: "p1", type: "experiment.produced", experiment_id: "e", task: "t-1", arm: "claude-haiku-5-5", replicate: 1 };

  it("reads the cell it names", () => {
    expect(requestSchema.parse(asked)).toEqual(asked);
  });

  it("refuses a replicate that is not a whole number", () => {
    expect(requestSchema.safeParse({ ...asked, replicate: "1" }).success).toBe(false);
  });
});
