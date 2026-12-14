import { describe, expect, it } from "vitest";
import { cellResultSchema } from "./protocol.js";

const cell = { task: "t", arm: "a", replicate: 0, permission: "bypass", state: "done", fingerprint: { station_version: "1", prompt_sha256: "x", model: "m", cli_version: "cluster:c1", start_sha: "s" }, produced: [], exit_code: null, wall_ms: 1, started_at: "now" };
const runsOn = { floor: "f", cluster: "c1", run: "r1", visit: "v1" };

describe("cellResultSchema runs_on", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#running-on-a-cluster
  it("keeps the floor, cluster, run and visit a cluster cell ran on", () => {
    expect(cellResultSchema.parse({ ...cell, runs_on: runsOn }).runs_on).toEqual(runsOn);
  });

  it("refuses a runs_on missing its visit", () => {
    expect(cellResultSchema.safeParse({ ...cell, runs_on: { floor: "f", cluster: "c1", run: "r1" } }).success).toBe(false);
  });
});
