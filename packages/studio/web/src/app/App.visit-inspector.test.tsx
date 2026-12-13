// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EXITS_WITH_3, WRITES_DRAFT } from "../../../src/backend/fake-agents.fixtures";
import { REVIEW_LOOP_COLLECTION } from "../../../src/backend/test-run.fixtures";
import { closeStudios, reloadPage } from "./app-page.fixtures";
import { findWaitingReview, inspectorTab, openedFolders, openReviewInspector, startReviewLoop, withScratchWorkspace } from "./test-run-page.fixtures";

afterEach(closeStudios);

async function openVisit(workspace: string, visitId: string, title: string): Promise<HTMLElement> {
  await startReviewLoop(workspace);
  await findWaitingReview();
  const row = await screen.findByRole("row", { name: new RegExp(`^${visitId}`) });
  await userEvent.click(within(row).getByText(visitId));

  return screen.findByRole("complementary", { name: title });
}

const UUID = /^[0-9a-f-]{36}$/;

function headingLinesOf(inspector: HTMLElement): string[] {
  return [...inspector.querySelectorAll("header p")].map((line) => line.textContent);
}

function graphNode(nodeId: string): HTMLElement {
  const node = document.querySelector<HTMLElement>(`[data-node="${nodeId}"]`);
  if (!node) throw new Error(`no graph node ${nodeId}`);

  return node;
}

function openReviewVisit(workspace: string): Promise<HTMLElement> {
  return openVisit(workspace, "002-review-1", "Visit 2, review");
}

async function draftNeedOfReview(workspace: string): Promise<HTMLElement> {
  await startReviewLoop(workspace);
  await findWaitingReview();
  const wentIn = await inspectorTab(await openReviewInspector(), "What went in");

  return within(wentIn).getByRole("definition");
}

const writingDraft = (format: string): string => WRITES_DRAFT.replace("printf 'A draft about tides.\\n' > draft.md", `printf '${format}' > draft.md`);

const LONG_PROMPT_COLLECTION = REVIEW_LOOP_COLLECTION.map((file) => (file.path.endsWith("draft-writer.md") ? { ...file, text: `${file.text}\n${"x".repeat(100 * 1024)}\n` } : file));

const STREAMS_OVER_1_MIB = WRITES_DRAFT.replace("> draft.md\n", `> draft.md\ni=0\nwhile [ $i -lt 420 ]; do printf '{"type":"assistant","message":"%s"}\\n' "$(head -c 3000 /dev/zero | tr '\\0' x)"; i=$((i+1)); done\n`);

async function openWriteTab(name: "Prompt" | "Transcript", workspace: string): Promise<HTMLElement> {
  return inspectorTab(await openVisit(workspace, "001-write-1", "Visit 1, write"), name);
}

describe("App test run visit selection", () => {
  it("marks the 001-write-1 row selected and puts the visit's floor id in the address when clicked", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();

      const row = await screen.findByRole("row", { name: /^001-write-1/ });
      await userEvent.click(within(row).getByText("001-write-1"));

      expect({
        selected: row.getAttribute("aria-selected"),
        visit: new URLSearchParams(window.location.hash.replace(/^#/, "")).get("visit"),
      }).toEqual({ selected: "true", visit: expect.stringMatching(UUID) });
    });
  }, 20_000);

  it("opens Visit 2, review with the draft need and its text A draft about tides. when the 002-review-1 row is clicked", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const wentIn = await inspectorTab(await openReviewVisit(workspace), "What went in");

      expect({
        need: within(wentIn).getByText("draft").textContent,
        text: within(wentIn).getByText("A draft about tides.").textContent,
      }).toEqual({ need: "draft", text: "A draft about tides.\n" });
    });
  }, 20_000);

  it("heads Visit 2, review with the title review, round 1, the meta line stand-in \u00b7 reviewer \u00b7 round 1, the station description and the floor visit id", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openReviewVisit(workspace);

      expect(headingLinesOf(inspector)).toEqual(["review, round 1", "stand-in \u00b7 reviewer \u00b7 round 1", "A person reads the draft and approves it or asks for changes.", expect.stringMatching(UUID)]);
    });
  }, 20_000);

  it("heads Visit 1, write with the meta line agent \u00b7 draft-writer \u00b7 round 1, the station description and the floor visit id", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openVisit(workspace, "001-write-1", "Visit 1, write");

      expect(headingLinesOf(inspector)).toEqual(["write, round 1", "agent \u00b7 draft-writer \u00b7 round 1", "An agent drafts a short text about the topic and addresses the reviewer's feedback.", expect.stringMatching(UUID)]);
    });
  }, 20_000);

  it("shows given topic https://example.com/tides in visit 1's Inspector as a link that opens in a new tab", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace, undefined, "https://example.com/tides");
      await findWaitingReview();
      const row = await screen.findByRole("row", { name: /^001-write-1/ });
      await userEvent.click(within(row).getByText("001-write-1"));
      const inspector = await screen.findByRole("complementary", { name: "Visit 1, write" });

      const link = within(await inspectorTab(inspector, "What went in")).getByRole("link", { name: "https://example.com/tides (opens in a new tab)" });

      expect({ href: link.getAttribute("href"), target: link.getAttribute("target") }).toEqual({ href: "https://example.com/tides", target: "_blank" });
    });
  }, 20_000);

  it("shows the outcome success with its description The draft is written to draft.md. under What came out when Visit 1, write is open", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openVisit(workspace, "001-write-1", "Visit 1, write");
      const cameOut = await inspectorTab(inspector, "What came out");

      expect(cameOut.querySelector("[data-outcome]")?.textContent).toEqual("success \u00b7 The draft is written to draft.md.");
    });
  }, 20_000);

  it("shows the produced draft text A draft about tides. under What came out when Visit 1, write is open", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openVisit(workspace, "001-write-1", "Visit 1, write");
      const cameOut = await inspectorTab(inspector, "What came out");
      expect({
        name: within(cameOut).getByRole("term").textContent,
        value: (await within(cameOut).findByText("A draft about tides.")).textContent,
      }).toEqual({ name: "draft", value: expect.stringMatching(/^A draft about tides\.\n\s*Open file$/) });
    });
  }, 20_000);

  it("opens the file <run folder>/.../draft.md when Open file is clicked on the draft under What came out of Visit 1, write", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace, opened) => {
      const inspector = await openVisit(workspace, "001-write-1", "Visit 1, write");
      const cameOut = await inspectorTab(inspector, "What came out");
      await userEvent.click(await within(cameOut).findByRole("button", { name: "Open file" }));

      expect(await openedFolders(opened)).toEqual([expect.stringMatching(new RegExp(`^${workspace}/review-loop-\\d{8}-\\d{6}/.*/draft\\.md$`))]);
    });
  }, 20_000);

  it("opens Visit 2, review when Next: review, round 1 is clicked under What came out of Visit 1, write", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openVisit(workspace, "001-write-1", "Visit 1, write");
      const cameOut = await inspectorTab(inspector, "What came out");
      await userEvent.click(within(cameOut).getByRole("button", { name: "Next: review, round 1" }));

      expect(await screen.findByRole("complementary", { name: "Visit 2, review" })).toBeTruthy();
    });
  }, 20_000);

  it("lists the tabs What went in, Prompt, Transcript, What came out when Visit 1, write is open", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openVisit(workspace, "001-write-1", "Visit 1, write");

      expect(within(within(inspector).getByRole("tablist")).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["What went in", "Prompt", "Transcript", "What came out"]);
    });
  }, 20_000);

  it("shows the prompt text the agent of Visit 1, write was given in the Prompt tab", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const panel = await openWriteTab("Prompt", workspace);

      expect(panel.textContent).toMatch(/^Write a short draft about tides into the file \S*draft\.md\.\n\nIf there is feedback, address it: /);
    });
  }, 20_000);

  it("says Cut at 64 KiB; the floor keeps only the first 64 KiB of the prompt. when the prompt of Visit 1, write is over 64 KiB", async () => {
    await withScratchWorkspace(
      WRITES_DRAFT,
      async (workspace) => {
        const panel = await openWriteTab("Prompt", workspace);

        expect(within(panel).queryByText(/^Cut at 64 KiB/)?.textContent).toEqual("Cut at 64 KiB; the floor keeps only the first 64 KiB of the prompt.");
      },
      LONG_PROMPT_COLLECTION,
    );
  }, 20_000);

  it("says Cut at 1 MiB; the whole transcript is in the visit's records on the floor. when the transcript of Visit 1, write is over 1 MiB", async () => {
    await withScratchWorkspace(STREAMS_OVER_1_MIB, async (workspace) => {
      const panel = await openWriteTab("Transcript", workspace);

      expect(within(panel).queryByText(/^Cut at 1 MiB/)?.textContent).toEqual("Cut at 1 MiB; the whole transcript is in the visit's records on the floor.");
    });
  }, 20_000);

  it("shows the result entry ✓ finished — 8.4 s · $0.0421 · 1 turn in the Transcript tab of Visit 1, write", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const panel = await openWriteTab("Transcript", workspace);

      expect(within(panel).getByText(/8\.4 s/).textContent).toEqual("✓ finished — 8.4 s · $0.0421 · 1 turn");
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

  it("shows the error agent failed: exit code 3 under What came out when Visit 1, write failed", async () => {
    await withScratchWorkspace(EXITS_WITH_3, async (workspace) => {
      await startReviewLoop(workspace);
      const row = await screen.findByRole("row", { name: /^001-write-1.*failed/ });
      await userEvent.click(within(row).getByText("001-write-1"));
      const inspector = await screen.findByRole("complementary", { name: "Visit 1, write" });
      const cameOut = await inspectorTab(inspector, "What came out");

      expect(within(cameOut).queryByText("agent failed: exit code 3")?.textContent).toEqual("agent failed: exit code 3");
    });
  }, 20_000);

  it("shows the failed outcome followed by the error agent failed: exit code 3 under What came out when Visit 1, write failed", async () => {
    await withScratchWorkspace(EXITS_WITH_3, async (workspace) => {
      await startReviewLoop(workspace);
      const row = await screen.findByRole("row", { name: /^001-write-1.*failed/ });
      await userEvent.click(within(row).getByText("001-write-1"));
      const inspector = await screen.findByRole("complementary", { name: "Visit 1, write" });
      const cameOut = await inspectorTab(inspector, "What came out");

      expect([...cameOut.querySelectorAll("[data-outcome], [data-error]")].map((line) => line.textContent)).toEqual(["failed", "agent failed: exit code 3"]);
    });
  }, 20_000);

  it("shows the draft need as file followed by the mark binary, 12 B when the draft file is a PNG header with NUL bytes", async () => {
    await withScratchWorkspace(writingDraft("\\211PNG\\r\\n\\032\\n\\000\\000\\000\\r"), async (workspace) => {
      const draftValue = await draftNeedOfReview(workspace);

      expect({
        path: draftValue.firstChild?.textContent,
        mark: within(draftValue).getByText(/^binary/).textContent,
      }).toEqual({ path: "file", mark: "binary, 12 B" });
    });
  }, 20_000);

  it("shows the draft need as its first 64 KiB followed by the mark cut at 64 KiB of 100 KiB when the draft file is 100 KiB of text", async () => {
    await withScratchWorkspace(WRITES_DRAFT.replace("printf 'A draft about tides.\\n' > draft.md", "head -c 102400 /dev/zero | tr '\\0' a > draft.md"), async (workspace) => {
      const draftValue = await draftNeedOfReview(workspace);

      expect({
        excerpt: draftValue.firstChild?.textContent,
        mark: within(draftValue).getByText(/^cut at/).textContent,
      }).toEqual({ excerpt: "a".repeat(65_536), mark: "cut at 64 KiB of 100 KiB" });
    });
  }, 20_000);
});
