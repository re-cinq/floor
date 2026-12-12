import { describe, expect, it } from "vitest";
import { requestSchema, serverFrameSchema } from "./protocol.js";

describe("experiment cell frames", () => {
  const runCell = { id: "r1", type: "experiment.run_cell", experiment_id: "e", task: "t-1", arm: "claude-haiku-5-5", replicate: 1, permission: "acceptEdits" };
  const cell = { task: "t-1", arm: "claude-haiku-5-5", replicate: 1, permission: "acceptEdits", state: "done", fingerprint: { station_version: "a", prompt_sha256: "b", model: "m", cli_version: "1", start_sha: "c" }, outcome: "success", produced: [{ name: "x", found: true }], exit_code: 0, wall_ms: 5, started_at: "2026-01-01T00:00:00Z" };

  it("reads an experiment.run_cell request and refuses a permission it does not know", () => {
    expect(requestSchema.parse(runCell)).toEqual(runCell);
    expect(requestSchema.safeParse({ ...runCell, permission: "yolo" }).success).toBe(false);
  });

  it("reads an experiment.cells request and an experiment.cell push", () => {
    expect(requestSchema.safeParse({ id: "r2", type: "experiment.cells", experiment_id: "e" }).success).toBe(true);
    const frame = { type: "experiment.cell", experiment_id: "e", cell };
    expect(serverFrameSchema.parse(frame)).toEqual(frame);
    expect(serverFrameSchema.safeParse({ ...frame, cell: { ...cell, state: "running" } }).success).toBe(false);
  });
});
