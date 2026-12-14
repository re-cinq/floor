// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import TestRunScreen from "./TestRunScreen";
import type { TestRunControls } from "./use-test-run";
import { bagRowsOf, cellsOf } from "./test-run-page.fixtures";
import { testStartControls } from "./test-start-controls.fixtures";
import type { TestPreviewResult, TestReadResult } from "@/socket/studio-connection";
import type { LineView } from "@protocol";

afterEach(cleanup);

const DRAFT_HASH = "sha256-268ad70eb5bc4737a2ae28162cbca30118cc94520e49ef1ac5f72c85d3f2caa9";

const line: LineView = {
  id: "review-loop",
  file: "review-loop/line.yaml",
  entry: "write",
  exit: "write",
  args: {},
  nodes: [{ id: "write", station: "writer", outcomes: ["success"], needs: [], produces: [], events: { startedBy: [], answeredBy: [], raises: [] } }],
  edges: [],
  problems: [],
};

const settledWithDraft: TestReadResult = {
  folder: "/w/review-loop-1",
  lineId: "review-loop",
  status: "settled",
  ending: { outcome: "finished" },
  visits: [],
  actions: {},
  bag: [{ name: "draft", kind: "file", ref: DRAFT_HASH, by: "001-write-1" }],
};

const controls: TestRunControls = {
  read: () => Promise.resolve(settledWithDraft),
  readVisit: (...[, visit]) => Promise.resolve({ visit, given: [], answerActions: [] }),
  report: () => Promise.resolve({}),
  sendEvent: () => Promise.resolve({}),
  openFolder: () => Promise.resolve({}),
  openFile: () => Promise.resolve({}),
  listFolder: () => Promise.reject(new Error("no folders")),
  cancel: () => Promise.resolve({}),
  replay: () => Promise.reject(new Error("no replay")),
  earlierAnswers: () => Promise.resolve([]),
  mockHarness: () => Promise.resolve({ harness: null }),
  mockAnswer: () => Promise.reject(new Error("no mock")),
  follow: () => () => undefined,
  turns: () => () => undefined,
  floorConnection: () => Promise.resolve({ url: "http://127.0.0.1:4100", token: "secret", envPath: "/w/.floor-studio/floor.env" }),
  postToFloor: () => Promise.resolve({ status: 200, body: "" }),
  storeBlob: () => Promise.resolve({ hash: "sha256-0" }),
  reopened: (listener) => {
    listener();

    return () => undefined;
  },
};

async function bagRowsWith(size: number | undefined) {
  const read = () => Promise.resolve({ ...settledWithDraft, bag: [{ name: "draft", kind: "file" as const, ref: DRAFT_HASH, by: "001-write-1", ...(size !== undefined && { size }) }] });

  render(<TestRunScreen line={line} run="run-1" controls={{ ...controls, read }} barActions={null} selectedVisit={undefined} onSelectVisit={() => undefined} onReplayed={() => undefined} onOpenRun={() => undefined} />);

  return bagRowsOf(await screen.findByRole("table", { name: "Bag" }));
}

describe("TestRunScreen Bag", () => {
  it("shows no sha256 hash as the value of the file item draft", async () => {
    render(<TestRunScreen line={line} run="run-1" controls={controls} barActions={null} selectedVisit={undefined} onSelectVisit={() => undefined} onReplayed={() => undefined} onOpenRun={() => undefined} />);
    const table = await screen.findByRole("table", { name: "Bag" });

    expect(bagRowsOf(table)).toEqual([{ name: "draft", kind: "file", value: expect.not.stringMatching(/sha256-/), by: "001-write-1" }]);
  });

  it("shows file · 12 KiB as the value of the file item draft of size 12288", async () => {
    expect(await bagRowsWith(12288)).toEqual([{ name: "draft", kind: "file", value: "file · 12 KiB", by: "001-write-1" }]);
  });

  it("shows file as the value of the file item draft of unknown size", async () => {
    expect(await bagRowsWith(undefined)).toEqual([{ name: "draft", kind: "file", value: "file", by: "001-write-1" }]);
  });
});

const runningWithWrite: TestReadResult = {
  folder: "/w/review-loop-1",
  lineId: "review-loop",
  status: "running",
  visits: [{ id: "visit-1", label: "001-write-1", nodeId: "write", iteration: 1, station: "writer", kind: "agent", needs: {}, report: null, openedAt: "2026-12-05T10:00:00.000Z", folder: "/w/review-loop-1/visit-1" }],
  actions: {},
};

const writeWhoAnswers: TestPreviewResult = {
  asked: [],
  missing: [],
  blockers: [],
  startItems: {},
  definitions: [],
  whoAnswers: [{ nodeId: "write", stationId: "writer", answeredBy: { kind: "agent", vendor: "claude", model: "claude-sonnet-5-5", launcher: "on this machine" } }],
};

describe("TestRunScreen Visits", () => {
  it("waits for preview before showing 001-write-1 so Who answers is filled on first render", async () => {
    let settlePreview: (preview: TestPreviewResult) => void = () => undefined;
    const preview = () => new Promise<TestPreviewResult>((resolve) => {
      settlePreview = resolve;
    });

    render(<TestRunScreen line={line} run="run-1" controls={{ ...controls, read: () => Promise.resolve(runningWithWrite) }} previewControls={testStartControls({ preview })} barActions={null} selectedVisit={undefined} onSelectVisit={() => undefined} onReplayed={() => undefined} onOpenRun={() => undefined} />);
    await screen.findByRole("button", { name: "Cancel" });
    const rowBeforePreview = screen.queryByRole("row", { name: /001-write-1/ });
    settlePreview(writeWhoAnswers);
    const row = await screen.findByRole("row", { name: /001-write-1.*running/ });

    expect({ rowBeforePreview, cells: cellsOf(row) }).toEqual({
      rowBeforePreview: null,
      cells: ["001-write-1", "write", "running", "", "not stated", "Open", "claude, model claude-sonnet-5-5, on this machine"],
    });
  });

  it("shows 001-write-1 with an empty Who answers when test.preview is refused", async () => {
    const preview = () => Promise.reject(new Error("the line cannot run locally"));

    render(<TestRunScreen line={line} run="run-1" controls={{ ...controls, read: () => Promise.resolve(runningWithWrite) }} previewControls={testStartControls({ preview })} barActions={null} selectedVisit={undefined} onSelectVisit={() => undefined} onReplayed={() => undefined} onOpenRun={() => undefined} />);
    const row = await screen.findByRole("row", { name: /001-write-1.*running/ });

    expect(cellsOf(row)).toEqual(["001-write-1", "write", "running", "", "not stated", "Open", ""]);
  });
});
