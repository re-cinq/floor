// @vitest-environment jsdom
import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EXITS_WITH_3, WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { closeStudios, reloadPage } from "./app-page.fixtures";
import { findWaitingReview, openedFolders, openReviewInspector, startReviewLoop, withScratchWorkspace } from "./test-run-page.fixtures";

afterEach(closeStudios);

async function openVisit(workspace: string, visitId: string, title: string): Promise<HTMLElement> {
  await startReviewLoop(workspace);
  await findWaitingReview();
  const row = await screen.findByRole("row", { name: new RegExp(`^${visitId}`) });
  await userEvent.click(within(row).getByText(visitId));

  return screen.findByRole("complementary", { name: title });
}

function graphNode(nodeId: string): HTMLElement {
  const node = document.querySelector<HTMLElement>(`[data-node="${nodeId}"]`);
  if (!node) throw new Error(`no graph node ${nodeId}`);

  return node;
}

async function openWriteTabAfterEditing(workspace: string, tab: string, edit: (visitFolder: string) => void): Promise<HTMLElement> {
  await startReviewLoop(workspace);
  await findWaitingReview();
  const [runFolder] = readdirSync(workspace);
  edit(join(workspace, runFolder!, "visits", "001-write-1"));
  const row = await screen.findByRole("row", { name: /^001-write-1/ });
  await userEvent.click(within(row).getByText("001-write-1"));
  const inspector = await screen.findByRole("complementary", { name: "Visit 1, write" });
  await userEvent.click(within(inspector).getByRole("tab", { name: tab }));

  return within(inspector).getByRole("tabpanel");
}

function openReviewVisit(workspace: string): Promise<HTMLElement> {
  return openVisit(workspace, "002-review-1", "Visit 2, review");
}

async function draftNeedAfterChanging(workspace: string, change: (draftPath: string) => void) {
  await startReviewLoop(workspace);
  await findWaitingReview();
  const [runFolder] = readdirSync(workspace);
  const draftPath = join(workspace, runFolder!, "visits", "001-write-1", "outputs", "draft.md");
  change(draftPath);
  const inspector = await openReviewInspector();

  return { draftPath, draftValue: within(inspector).getByRole("definition") };
}

describe("App test run visit selection", () => {
  it("marks the 001-write-1 row selected and puts visit=001-write-1 in the address when clicked", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();

      const row = await screen.findByRole("row", { name: /^001-write-1/ });
      await userEvent.click(within(row).getByText("001-write-1"));

      expect({
        selected: row.getAttribute("aria-selected"),
        visit: new URLSearchParams(window.location.hash.replace(/^#/, "")).get("visit"),
      }).toEqual({ selected: "true", visit: "001-write-1" });
    });
  }, 20_000);

  it("opens Visit 2, review with the draft need and its text A draft about tides. when the 002-review-1 row is clicked", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openReviewVisit(workspace);

      expect({
        need: within(inspector).getByText("draft").textContent,
        text: within(inspector).getByText("A draft about tides.").textContent,
      }).toEqual({ need: "draft", text: "A draft about tides.\n" });
    });
  }, 20_000);

  it("titles Visit 2, review as review, round 1 with a meta line naming visit 2, you standing in for reviewer and the station description", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openReviewVisit(workspace);
      const meta = "Visit 2 \u00b7 you stand in for reviewer \u00b7 A person reads the draft and approves it or asks for changes.";

      expect({
        title: within(inspector).getByText("review, round 1").textContent,
        meta: within(inspector).getByText(meta).textContent,
      }).toEqual({ title: "review, round 1", meta });
    });
  }, 20_000);

  it("gives Visit 1, write the meta line Visit 1 \u00b7 agent draft-writer \u00b7 An agent drafts a short text about the topic and addresses the reviewer's feedback.", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openVisit(workspace, "001-write-1", "Visit 1, write");
      const meta = "Visit 1 \u00b7 agent draft-writer \u00b7 An agent drafts a short text about the topic and addresses the reviewer's feedback.";

      expect(within(inspector).getByText(meta).textContent).toEqual(meta);
    });
  }, 20_000);

  it("shows given topic https://example.com/tides in visit 1's Inspector as a link that opens in a new tab", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace, undefined, "https://example.com/tides");
      await findWaitingReview();
      const row = await screen.findByRole("row", { name: /^001-write-1/ });
      await userEvent.click(within(row).getByText("001-write-1"));
      const inspector = await screen.findByRole("complementary", { name: "Visit 1, write" });

      const link = within(inspector).getByRole("link", { name: "https://example.com/tides (opens in a new tab)" });

      expect({ href: link.getAttribute("href"), target: link.getAttribute("target") }).toEqual({ href: "https://example.com/tides", target: "_blank" });
    });
  }, 20_000);

  it("shows the outcome success with its description The draft is written to draft.md. under What came out when Visit 1, write is open", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openVisit(workspace, "001-write-1", "Visit 1, write");
      const cameOut = within(inspector).getByRole("region", { name: "What came out" });

      expect(within(cameOut).getByText(/^success/).textContent).toEqual("success \u00b7 The draft is written to draft.md.");
    });
  }, 20_000);

  it("shows the produced draft with its run-relative file path under What came out when Visit 1, write is open", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openVisit(workspace, "001-write-1", "Visit 1, write");
      const cameOut = within(inspector).getByRole("region", { name: "What came out" });
      expect({
        name: within(cameOut).getByRole("term").textContent,
        value: within(cameOut).getByRole("definition").textContent,
      }).toEqual({ name: "draft", value: "visits/001-write-1/outputs/draft.md" });
    });
  }, 20_000);

  it("holds the tabs Given, Prompt, Transcript under What went in when Visit 1, write is open", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openVisit(workspace, "001-write-1", "Visit 1, write");
      const wentIn = within(inspector).getByRole("region", { name: "What went in" });

      expect(within(wentIn).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Given", "Prompt", "Transcript"]);
    });
  }, 20_000);

  it("opens Visit 2, review when Next: review, round 1 is clicked under What came out of Visit 1, write", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openVisit(workspace, "001-write-1", "Visit 1, write");
      const cameOut = within(inspector).getByRole("region", { name: "What came out" });
      await userEvent.click(within(cameOut).getByRole("button", { name: "Next: review, round 1" }));

      expect(await screen.findByRole("complementary", { name: "Visit 2, review" })).toBeTruthy();
    });
  }, 20_000);

  it("shows the text of the prompt.md the agent of Visit 1, write was given when the Prompt tab is selected", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openVisit(workspace, "001-write-1", "Visit 1, write");
      const [runFolder] = readdirSync(workspace);
      const prompt = readFileSync(join(workspace, runFolder!, "visits", "001-write-1", "prompt.md"), "utf8");
      await userEvent.click(within(inspector).getByRole("tab", { name: "Prompt" }));

      expect(within(inspector).getByRole("tabpanel").textContent).toEqual(prompt);
    });
  }, 20_000);

  it("shows the result entry 1 turn, 8.4 s, $0.0421 when the Transcript tab of Visit 1, write is selected", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openVisit(workspace, "001-write-1", "Visit 1, write");
      await userEvent.click(within(inspector).getByRole("tab", { name: "Transcript" }));

      expect(within(within(inspector).getByRole("tabpanel")).getByText(/8\.4 s/).textContent).toEqual("1 turn, 8.4 s, $0.0421");
    });
  }, 20_000);

  it("says Cut at 1 MiB; the whole transcript is in transcript.jsonl in the visit's folder. when the transcript of Visit 1, write is over 1 MiB", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const bulkyLine = `${JSON.stringify({ type: "assistant", message: "x".repeat(400_000) })}\n`;
      const panel = await openWriteTabAfterEditing(workspace, "Transcript", (visitFolder) => appendFileSync(join(visitFolder, "transcript.jsonl"), bulkyLine.repeat(3)));

      expect(within(panel).queryByText(/^Cut at 1 MiB/)?.textContent).toEqual("Cut at 1 MiB; the whole transcript is in transcript.jsonl in the visit's folder.");
    });
  }, 20_000);

  it("says Cut at 64 KiB; the whole prompt is in prompt.md in the visit's folder. when the prompt of Visit 1, write is over 64 KiB", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const panel = await openWriteTabAfterEditing(workspace, "Prompt", (visitFolder) => writeFileSync(join(visitFolder, "prompt.md"), "x".repeat(100 * 1024)));

      expect(within(panel).queryByText(/^Cut at 64 KiB/)?.textContent).toEqual("Cut at 64 KiB; the whole prompt is in prompt.md in the visit's folder.");
    });
  }, 20_000);

  it("opens no Inspector when Open visit folder 001-write-1 is clicked, only the folder", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace, opened) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      await userEvent.click(await screen.findByRole("button", { name: "Open visit folder 001-write-1" }));
      await openedFolders(opened);

      expect(screen.queryByRole("complementary", { name: "Visit 1, write" })).toBeNull();
    });
  }, 20_000);

  it("opens Visit 1, write when the write node of the graph is clicked", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      await userEvent.click(graphNode("write"));

      expect(await screen.findByRole("complementary", { name: "Visit 1, write" })).toBeTruthy();
    });
  }, 20_000);

  it("keeps Visit 1, write open when the abandoned node of the graph, which has no visit, is clicked", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await openVisit(workspace, "001-write-1", "Visit 1, write");
      await userEvent.click(graphNode("abandoned"));

      expect(screen.queryByRole("complementary", { name: "Visit 1, write" })).not.toBeNull();
    });
  }, 20_000);

  it("marks the write node of the graph selected when the 001-write-1 row is clicked", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await openVisit(workspace, "001-write-1", "Visit 1, write");

      expect(graphNode("write").getAttribute("data-selected")).toEqual("true");
    });
  }, 20_000);

  it("offers only the Given tab for Visit 2, review, answered by a person", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openReviewVisit(workspace);

      expect(within(inspector).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Given"]);
    });
  }, 20_000);

  it.each([
    { way: "Escape is pressed", close: () => userEvent.keyboard("{Escape}") },
    { way: "Close is clicked", close: (inspector: HTMLElement) => userEvent.click(within(inspector).getByRole("button", { name: "Close" })) },
  ])("closes Visit 2, review and takes visit out of the address when $way", async ({ close }) => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openReviewVisit(workspace);
      await close(inspector);

      expect({
        open: screen.queryByRole("complementary", { name: "Visit 2, review" }) !== null,
        visit: new URLSearchParams(window.location.hash.replace(/^#/, "")).get("visit"),
      }).toEqual({ open: false, visit: null });
    });
  }, 20_000);

  it("reopens Visit 1, write when the page is reloaded with visit=001-write-1 in the address", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await openVisit(workspace, "001-write-1", "Visit 1, write");
      reloadPage();

      expect(await screen.findByRole("complementary", { name: "Visit 1, write" })).toBeTruthy();
    });
  }, 20_000);

  it("leaves the write node of the graph unmarked when Visit 1, write is closed with Close", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openVisit(workspace, "001-write-1", "Visit 1, write");
      await userEvent.click(within(inspector).getByRole("button", { name: "Close" }));

      expect(graphNode("write").getAttribute("data-selected")).toBeNull();
    });
  }, 20_000);

  it("shows the refusal cannot read the transcript, illegal operation on a directory, when the transcript of Visit 2, review is a folder", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      const [runFolder] = readdirSync(workspace);
      const transcript = join(workspace, runFolder!, "visits", "002-review-1", "transcript.jsonl");
      mkdirSync(transcript, { recursive: true });
      const row = await screen.findByRole("row", { name: /^002-review-1/ });
      await userEvent.click(within(row).getByText("002-review-1"));

      expect((await screen.findByRole("alert")).textContent).toEqual(`cannot read ${transcript}: EISDIR: illegal operation on a directory, read`);
    });
  }, 20_000);

  it("shows the error the agent exited with code 3 under What came out when Visit 1, write failed", async () => {
    await withScratchWorkspace(EXITS_WITH_3, async (workspace) => {
      await startReviewLoop(workspace);
      const row = await screen.findByRole("row", { name: /^001-write-1.*failed/ });
      await userEvent.click(within(row).getByText("001-write-1"));
      const inspector = await screen.findByRole("complementary", { name: "Visit 1, write" });
      const cameOut = within(inspector).getByRole("region", { name: "What came out" });

      expect(within(cameOut).queryByText("the agent exited with code 3")?.textContent).toEqual("the agent exited with code 3");
    });
  }, 20_000);

  it("shows unreadable: EISDIR: illegal operation on a directory, read in place of the draft text when the draft file is a folder", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      const [runFolder] = readdirSync(workspace);
      const draftPath = join(workspace, runFolder!, "visits", "001-write-1", "outputs", "draft.md");
      rmSync(draftPath);
      mkdirSync(draftPath);
      const row = await screen.findByRole("row", { name: /^002-review-1/ });
      await userEvent.click(within(row).getByText("002-review-1"));
      const inspector = await screen.findByRole("complementary", { name: "Visit 2, review" });

      expect(within(inspector).getByText("unreadable: EISDIR: illegal operation on a directory, read").textContent).toEqual("unreadable: EISDIR: illegal operation on a directory, read");
    });
  }, 20_000);

  it("shows the draft need as its path followed by a missing mark when the draft file was deleted", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const { draftPath, draftValue } = await draftNeedAfterChanging(workspace, (path) => rmSync(path));

      expect({
        path: draftValue.firstChild?.textContent,
        mark: within(draftValue).getByText("missing").textContent,
      }).toEqual({ path: draftPath, mark: "missing" });
    });
  }, 20_000);

  it("shows the draft need as its path followed by the mark binary, 12 B when the draft file is a PNG header with NUL bytes", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
      const { draftPath, draftValue } = await draftNeedAfterChanging(workspace, (path) => writeFileSync(path, pngHeader));

      expect({
        path: draftValue.firstChild?.textContent,
        mark: within(draftValue).getByText(/^binary/).textContent,
      }).toEqual({ path: draftPath, mark: "binary, 12 B" });
    });
  }, 20_000);

  it("shows the draft need as its first 64 KiB followed by the mark cut at 64 KiB of 100 KiB when the draft file is 100 KiB of text", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const { draftValue } = await draftNeedAfterChanging(workspace, (path) => writeFileSync(path, "a".repeat(102_400)));

      expect({
        excerpt: draftValue.firstChild?.textContent,
        mark: within(draftValue).getByText(/^cut at/).textContent,
      }).toEqual({ excerpt: "a".repeat(65_536), mark: "cut at 64 KiB of 100 KiB" });
    });
  }, 20_000);
});
