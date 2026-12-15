import { describe, expect, it } from "vitest";
import { collectionView } from "./backend/collection-view.js";
import { WORKER_COLLECTION } from "./backend/collection-view.fixtures.js";
import { PROTOCOL_VERSION, REQUEST_TYPES, cellResultSchema, collectionFrame, requestSchema, serverFrameSchema } from "./protocol.js";

describe("requestSchema", () => {
  it("reads a collection.read request with an id", () => {
    expect(requestSchema.parse({ id: "r1", type: "collection.read" })).toEqual({ id: "r1", type: "collection.read" });
  });

  it("refuses a request with no id", () => {
    expect(requestSchema.safeParse({ type: "collection.read" }).success).toBe(false);
  });

  it("refuses a request type nobody handles", () => {
    expect(requestSchema.safeParse({ id: "r1", type: "run.nope" }).success).toBe(false);
  });

  it("refuses a request that carries a field it does not define", () => {
    expect(requestSchema.safeParse({ id: "r1", type: "collection.read", fixture: "x" }).success).toBe(false);
  });

  it("refuses a test.start whose gitAndGh is the string yes", () => {
    const start = { id: "r1", type: "test.start", line: "a.yaml", workspace: "/w", entered: {}, permission: "acceptEdits", gitAndGh: "yes" };
    expect(requestSchema.safeParse(start).success).toBe(false);
  });

  it("reads an experiment.check_tasks request naming an experiment", () => {
    expect(requestSchema.parse({ id: "r1", type: "experiment.check_tasks", experiment_id: "alpha" })).toEqual({ id: "r1", type: "experiment.check_tasks", experiment_id: "alpha" });
  });

  it("reads a cell result that carries its acceptance scoring", () => {
    const cell = { task: "t", arm: "a", replicate: 0, permission: "bypass", state: "done", fingerprint: { station_version: "1", prompt_sha256: "x", model: "m", cli_version: "1", start_sha: "s" }, produced: [], exit_code: 0, wall_ms: 1, started_at: "now" };
    const acceptance = { red_on_base: true, green_after: false, passed: false, tail: "t", timed_out: false };

    expect(cellResultSchema.parse({ ...cell, acceptance }).acceptance).toEqual(acceptance);
  });

  it("lists every request type there is", () => {
    expect(REQUEST_TYPES).toEqual(["collection.read", "agent.write", "extra.write", "fixture.write", "fixture.read", "run.preview", "run.start", "run.cancel", "run.read", "test.start", "test.replay", "test.report", "test.cancel", "test.read", "test.visit", "test.preview", "folder.open", "file.open", "folder.list", "test.event", "test.last", "test.list", "test.answers", "mock.harness", "test.mock", "github.status", "floor.connection", "floor.workers", "floor.post", "floor.blob", "experiment.list", "experiment.create", "experiment.save", "experiment.read", "experiment.validate", "experiment.plan", "experiment.run_cell", "experiment.start", "experiment.cancel", "experiment.progress", "experiment.results", "experiment.check_tasks", "experiment.transcript", "experiment.diff", "experiment.produced", "experiment.judge_cell", "models.list", "clusters.list"]);
  });
});

describe("serverFrameSchema", () => {
  it.each([
    { type: "hello", version: PROTOCOL_VERSION },
    { id: "r1", type: "result", result: { lines: [] } },
    { id: "r1", type: "refused", reason: "no" },
    { type: "refused", reason: "not JSON" },
    { type: "collection", collection: { lines: [], agents: [], refused: [], counts: { lines: 0, agents: 0, refused: 0, problems: 0 } } },
  ])("reads the frame $type", (frame) => {
    expect(serverFrameSchema.parse(frame)).toEqual(frame);
  });

  it("reads a run.ended frame whose edge has unattendedMax 1", () => {
    const frame = { type: "run.ended", run: "r1", exitCode: 0, edge: { from: "work", to: "work", on: "failed", unattendedMax: 1 } };

    expect(serverFrameSchema.parse(frame)).toEqual(frame);
  });

  it("refuses a collection push that holds no collection", () => {
    expect(serverFrameSchema.safeParse({ type: "collection", collection: 7 }).success).toBe(false);
  });
});

describe("collectionFrame", () => {
  const withWorkNode = (change: Record<string, unknown>) => {
    const collection = collectionView(WORKER_COLLECTION, { hostKeys: [], groups: [] });
    const [flow] = collection.lines;
    const nodes = flow.nodes.map((node) => (node.id === "work" ? { ...node, ...change } : node));

    return { type: "collection", collection: { ...collection, lines: [{ ...flow, nodes }] } };
  };

  it("accepts the worker collection", () => {
    expect(collectionFrame.safeParse(withWorkNode({})).success).toBe(true);
  });

  it.each([
    { field: "agent prompt 5", change: { agent: { name: "worker", file: "agents/worker.md", prompt: 5, settings: {} } } },
    { field: "events undefined", change: { events: undefined } },
    { field: "needs [undefined]", change: { needs: [undefined] } },
    { field: "produces [7]", change: { produces: [7] } },
  ])("refuses a collection whose work node has $field", ({ change }) => {
    expect(collectionFrame.safeParse(withWorkNode(change)).success).toBe(false);
  });
});
