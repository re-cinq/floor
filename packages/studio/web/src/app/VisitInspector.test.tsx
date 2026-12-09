// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import VisitInspector, { type Answering } from "./VisitInspector";
import type { TestRunControls } from "./use-test-run";
import type { TestReadResult } from "@/socket/studio-connection";
import type { LineView, ProducedFile } from "@protocol";

afterEach(cleanup);

type VisitRow = TestReadResult["visits"][number];

const approve: Answering["actions"][number] = { kind: "report", outcome: "approved", fields: [], others: [] };

const controls: TestRunControls = {
  read: () => Promise.reject(new Error("not read here")),
  readVisit: (...[, visit]) => Promise.resolve({ visit, given: [], answerActions: [approve] }),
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
  reopened: () => () => undefined,
};

const approveStation: LineView["nodes"][number] = { id: "approve", outcomes: ["approved"], needs: [], produces: [], events: { startedBy: [], answeredBy: [], raises: [] } };

const answering: Answering = { stationId: "approve-release", actions: [approve], report: () => undefined, sendEvent: () => undefined, listFolder: undefined };

const waitingHuman: VisitRow = { id: "0001-approve-1", nodeId: "approve", iteration: 1, station: "approve-release", kind: "stand-in", needs: {}, report: null, openedAt: "2026-12-05T10:00:01.000Z" };

function renderInspector(visit: VisitRow, inspectorControls: TestRunControls = controls) {
  render(<VisitInspector line="release" run="run-1" folder={undefined} visit={visit} station={approveStation} controls={inspectorControls}visits={[visit]} onSelectVisit={() => undefined} onClose={() => undefined} answering={answering} />);
}

const RECEIPT_HASH = "sha256-44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a";

const valueOfName = async (name: string): Promise<string | null | undefined> => (await screen.findByText(name, { selector: "dt" })).nextElementSibling?.textContent;

describe("VisitInspector floor file", () => {
  it("shows the produced file receipt as file, not its sha256 hash, under What came out", async () => {
    const visit: VisitRow = { ...waitingHuman, report: { outcome: "approved", produced: { receipt: RECEIPT_HASH } } };

    render(<VisitInspector line="release" run="run-1" folder={undefined} visit={visit} station={approveStation} controls={controls} visits={[visit]} onSelectVisit={() => undefined} onClose={() => undefined} />);

    expect(await valueOfName("receipt")).toEqual("file");
  });

  it("shows the binary given file receipt as file, not its sha256 hash, under What went in", async () => {
    const readVisit: TestRunControls["readVisit"] = (...[, visit]) => Promise.resolve({ visit, given: [{ name: "receipt", kind: "file", ref: RECEIPT_HASH, size: 4, binary: true }], answerActions: [] });
    const visit: VisitRow = { ...waitingHuman, needs: { receipt: RECEIPT_HASH } };

    render(<VisitInspector line="release" run="run-1" folder={undefined} visit={visit} station={approveStation} controls={{ ...controls, readVisit }} visits={[visit]} onSelectVisit={() => undefined} onClose={() => undefined} />);

    expect(await valueOfName("receipt")).toEqual("file binary, 4 B");
  });
});

describe("VisitInspector produced file", () => {
  const answeredAgent: VisitRow = { ...waitingHuman, kind: "agent", report: { outcome: "approved", produced: { notes: RECEIPT_HASH } } };

  function renderAnswered(file: ProducedFile, controlsOverrides: Partial<TestRunControls> = {}) {
    const readVisit: TestRunControls["readVisit"] = (...[, row]) => Promise.resolve({ visit: row, given: [], answerActions: [], produced: [file] });

    render(<VisitInspector line="release" run="run-1" folder={undefined} visit={answeredAgent} station={approveStation} controls={{ ...controls, readVisit, ...controlsOverrides }} visits={[answeredAgent]} onSelectVisit={() => undefined} onClose={() => undefined} />);
  }

  it("opens /runs/r1/v1/notes.md when Open file is clicked on the notes entry", async () => {
    const openFile = vi.fn(() => Promise.resolve({}));

    renderAnswered({ name: "notes", found: true, ref: RECEIPT_HASH, text: "Tide table fixed.", size: 17, path: "/runs/r1/v1/notes.md" }, { openFile });

    fireEvent.click(await screen.findByRole("button", { name: "Open file" }));

    expect(openFile.mock.calls).toEqual([["/runs/r1/v1/notes.md"]]);
  });

  it("shows no Open file button when the notes entry has no path", async () => {
    renderAnswered({ name: "notes", found: true, ref: RECEIPT_HASH, text: "Tide table fixed.", size: 17 });
    await screen.findByText("Tide table fixed.");

    expect(screen.queryByRole("button", { name: "Open file" })).toBeNull();
  });

  it("shows no Open file button when the notes entry was not found", async () => {
    renderAnswered({ name: "notes", found: false, ref: RECEIPT_HASH, path: "/runs/r1/v1/notes.md" });
    await valueOfName("notes");

    expect(screen.queryByRole("button", { name: "Open file" })).toBeNull();
  });

  it("shows notes as file with a missing mark and no content when the produced file was not found", async () => {
    renderAnswered({ name: "notes", found: false, ref: RECEIPT_HASH });

    expect(await valueOfName("notes")).toEqual("file missing");
  });

  it("shows the notes excerpt with a cut at 64 KiB of 98 KiB mark when the produced file was cut", async () => {
    renderAnswered({ name: "notes", found: true, ref: RECEIPT_HASH, text: "Tide table fi", size: 100_000, cut: true });

    expect(await valueOfName("notes")).toEqual("Tide table fi cut at 64 KiB of 98 KiB");
  });

  it("renders the stored notes markdown under What came out as a Notes heading and Tide table fixed.", async () => {
    const notesText = "# Notes\nTide table fixed.";
    renderAnswered({ name: "notes", found: true, ref: RECEIPT_HASH, text: notesText, size: 25 });

    expect({
      heading: (await screen.findByRole("heading", { name: "Notes" })).textContent,
      text: (await screen.findByText("Tide table fixed.")).textContent,
      bareFile: screen.queryByText("file"),
    }).toEqual({ heading: "Notes", text: "Tide table fixed.", bareFile: null });
  });
});

describe("VisitInspector run again", () => {
  it("replays 0001-approve-1 once when Run again from here is clicked twice while the replay is pending", async () => {
    const replayed: string[] = [];

    const onRunAgain = (visit: string) => {
      replayed.push(visit);

      return new Promise<void>(() => undefined);
    };

    render(<VisitInspector line="release" run="run-1" folder={undefined} visit={waitingHuman} station={approveStation} controls={controls} visits={[waitingHuman]} onSelectVisit={() => undefined} onClose={() => undefined} onRunAgain={onRunAgain} />);
    const runAgain = await screen.findByRole("button", { name: "Run again from here" });
    fireEvent.click(runAgain);
    fireEvent.click(runAgain);

    expect(replayed).toEqual(["0001-approve-1"]);
  });
});

describe("VisitInspector cut notices", () => {
  const cutDetail = { given: [], answerActions: [], prompt: "Write the", promptCut: true as const, transcript: [{ stream: "stdout" as const, text: '{"type":"assistant"}' }], transcriptCut: true as const };

  async function noticeOf(visit: VisitRow, tab: string, notice: RegExp): Promise<string | null> {
    const readVisit: TestRunControls["readVisit"] = (...[, row]) => Promise.resolve({ visit: row, ...cutDetail });

    renderInspector(visit, { ...controls, readVisit });
    fireEvent.click(await screen.findByRole("tab", { name: tab }));

    return (await within(await screen.findByRole("tabpanel", { name: tab })).findByText(notice)).textContent;
  }

  const floorVisit: VisitRow = { ...waitingHuman, floorVisitId: "0001-approve-1" };

  it.each([
    { tab: "Transcript", on: "an old visit", visit: waitingHuman, pattern: /^Cut at 1 MiB/, expected: "Cut at 1 MiB; the whole transcript is in transcript.jsonl in the visit's folder." },
    { tab: "Prompt", on: "an old visit", visit: waitingHuman, pattern: /^Cut at 64 KiB/, expected: "Cut at 64 KiB; the whole prompt is in prompt.md in the visit's folder." },
    { tab: "Transcript", on: "a floor visit", visit: floorVisit, pattern: /^Cut at 1 MiB/, expected: "Cut at 1 MiB; the whole transcript is in the visit's records on the floor." },
    { tab: "Prompt", on: "a floor visit", visit: floorVisit, pattern: /^Cut at 64 KiB/, expected: "Cut at 64 KiB; the floor keeps only the first 64 KiB of the prompt." },
  ])("shows the $tab notice '$expected' on $on", async ({ tab, visit, pattern, expected }) => {
    expect(await noticeOf(visit, tab, pattern)).toEqual(expected);
  });
});

describe("VisitInspector What went in", () => {
  it("lists What went in, Prompt, Transcript and What came out in one tablist, with only the given list under What went in, for an agent visit", async () => {
    const agentDetail = { given: [{ name: "ticket", kind: "value" as const, ref: "Fix tides.", text: "Fix tides." }], answerActions: [], prompt: "Work on the ticket.", transcript: [{ stream: "stdout" as const, text: '{"type":"assistant"}' }] };
    const readVisit: TestRunControls["readVisit"] = (...[, row]) => Promise.resolve({ visit: row, ...agentDetail });

    renderInspector(waitingHuman, { ...controls, readVisit });
    fireEvent.click(await screen.findByRole("tab", { name: "What went in" }));
    const wentIn = await screen.findByRole("tabpanel", { name: "What went in" });
    await within(wentIn).findByText("ticket", { selector: "dt" });

    const tablists = screen.getAllByRole("tablist");

    expect({
      tabs: tablists.map((tablist) => within(tablist).getAllByRole("tab").map((tab) => tab.textContent)),
      headings: within(wentIn).queryAllByRole("heading").map((heading) => heading.textContent),
    }).toEqual({ tabs: [["What went in", "Prompt", "Transcript", "What came out"]], headings: [] });
  });
});

describe("VisitInspector Transcript tab before any turn", () => {
  const withoutTranscript: TestRunControls = {
    ...controls,
    readVisit: (...[, row]) => Promise.resolve({ visit: row, given: [], answerActions: [], prompt: "Work on the ticket." }),
  };

  const tabNames = () => screen.getAllByRole("tab").map((tab) => tab.textContent);

  it("lists What went in, Prompt, Transcript and What came out, with Transcript reading No turns yet., for an agent visit without a transcript", async () => {
    const agentVisit: VisitRow = { ...waitingHuman, kind: "agent" };

    renderInspector(agentVisit, withoutTranscript);
    await screen.findByRole("tab", { name: "Prompt" });
    const tabs = tabNames();
    fireEvent.click(await screen.findByRole("tab", { name: "Transcript" }));

    expect({ tabs, panel: (await screen.findByRole("tabpanel", { name: "Transcript" })).textContent }).toEqual({
      tabs: ["What went in", "Prompt", "Transcript", "What came out"],
      panel: "No turns yet.",
    });
  });

  it("lists What went in, Prompt and What came out, with no Transcript tab, for a service visit without a transcript", async () => {
    const serviceVisit: VisitRow = { ...waitingHuman, kind: "service" };

    renderInspector(serviceVisit, withoutTranscript);
    await screen.findByRole("tab", { name: "Prompt" });

    expect(tabNames()).toEqual(["What went in", "Prompt", "What came out"]);
  });
});

describe("VisitInspector waiting human visit", () => {
  it("shows no As the worker sends it section without a floorVisitId", async () => {
    renderInspector(waitingHuman);
    await screen.findByRole("button", { name: /approved/ });

    expect({
      heading: screen.queryByText("As the worker sends it"),
      editor: screen.queryByRole("textbox", { name: "Event JSON" }),
    }).toEqual({ heading: null, editor: null });
  });

  it("shows the As the worker sends it section with Event JSON and Copy as curl with a floorVisitId", async () => {
    renderInspector({ ...waitingHuman, floorVisitId: "0001-approve-1" });
    await screen.findByRole("button", { name: /approved/ });

    expect({
      heading: screen.queryByText("As the worker sends it")?.textContent,
      editor: (await screen.findByRole("textbox", { name: "Event JSON" })).tagName,
      copy: (await screen.findByRole("button", { name: "Copy as curl" })).tagName,
    }).toEqual({ heading: "As the worker sends it", editor: "TEXTAREA", copy: "BUTTON" });
  });
});

describe("VisitInspector without a chosen visit", () => {
  it("renders nothing when no visit is chosen", () => {
    const { container } = render(<VisitInspector line="release" run="run-1" folder={undefined} visit={undefined} station={approveStation} controls={controls} visits={[]} onSelectVisit={() => undefined} onClose={() => undefined} answering={answering} />);

    expect(container.innerHTML).toBe("");
  });
});

describe("VisitInspector visit detail", () => {
  it("reads the visit detail twice when the visit's report arrives after the Inspector opened", async () => {
    const readVisit = vi.fn(controls.readVisit);
    const watching = { ...controls, readVisit };
    const inspectorOf = (visit: VisitRow) => <VisitInspector line="release" run="run-1" folder={undefined} visit={visit} station={approveStation} controls={watching} visits={[visit]} onSelectVisit={() => undefined} onClose={() => undefined} answering={answering} />;
    const { rerender } = render(inspectorOf(waitingHuman));
    await screen.findByRole("button", { name: /approved/ });

    rerender(inspectorOf({ ...waitingHuman, report: { outcome: "approved" } }));

    await vi.waitFor(() => expect(readVisit).toHaveBeenCalledTimes(2));
  });
});
