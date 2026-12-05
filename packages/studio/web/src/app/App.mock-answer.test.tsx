// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { closeStudios } from "./app-page.fixtures";
import { GOOD_REPLY, openWaitingAnswer, withWaitingReviewAndHarnesses, withWaitingReviewAndSlowClaude } from "./mock-answer-page.fixtures";
import { answerInInspector, openVisitInspector } from "./test-run-page.fixtures";

afterEach(closeStudios);

const FAILING_CLAUDE = { exitCode: 1, stderr: "not logged in" };

function mockButtonOf(form: HTMLElement): HTMLElement {
  return within(form).getByRole("button", { name: /^Mock/ });
}

async function answerAsMocked(form: HTMLElement) {
  await userEvent.click(await within(form).findByRole("button", { name: "Mock with Claude" }));
  await within(form).findByRole("status");

  return {
    mode: (within(form).getByRole("combobox", { name: "review_mode" }) as HTMLSelectElement).value,
    feedback: (within(form).getByRole("textbox", { name: "review_feedback" }) as HTMLTextAreaElement).value,
    evidenceText: (within(form).getByRole("textbox", { name: "evidence" }) as HTMLTextAreaElement).value,
    status: within(form).getByRole("status").textContent,
  };
}

describe("App Mock button on a waiting review visit", () => {
  it("offers no button named Mock with when neither claude nor codex is on PATH", async () => {
    await withWaitingReviewAndHarnesses({}, async () => {
      const form = await openWaitingAnswer();

      expect(within(form).queryAllByRole("button", { name: /^Mock with/ })).toEqual([]);
    });
  }, 30_000);

  it("offers no Mock button in Edit the answer of the reported 002-review-1", async () => {
    await withWaitingReviewAndHarnesses({ claude: [GOOD_REPLY] }, async () => {
      await answerInInspector("approved");
      await screen.findByText("finished");
      await openVisitInspector("002-review-1", "Visit 2, review");
      const inspector = await screen.findByRole("complementary", { name: "Visit 2, review" });

      await userEvent.click(within(inspector).getByRole("button", { name: "Edit the answer" }));

      expect(within(inspector).queryAllByRole("button", { name: /^Mock with/ })).toEqual([]);
    });
  }, 30_000);

  it("alerts claude ended with exit code 1: not logged in and leaves review_feedback empty when claude exits 1", async () => {
    await withWaitingReviewAndHarnesses({ claude: [FAILING_CLAUDE] }, async () => {
      const form = await openWaitingAnswer("changes_requested");

      await userEvent.click(await within(form).findByRole("button", { name: "Mock with Claude" }));

      expect({
        alert: (await screen.findByRole("alert")).textContent,
        feedback: (within(form).getByRole("textbox", { name: "review_feedback" }) as HTMLTextAreaElement).value,
      }).toEqual({ alert: "claude ended with exit code 1: not logged in", feedback: "" });
    });
  }, 30_000);

  it("names the button Mock with Claude when claude is on PATH", async () => {
    await withWaitingReviewAndHarnesses({ claude: [GOOD_REPLY] }, async () => {
      const form = await openWaitingAnswer();

      expect((await within(form).findByRole("button", { name: /^Mock/ })).textContent).toBe("Mock with Claude");
    });
  }, 30_000);

  it("names the button Mock with Codex when only codex is on PATH", async () => {
    await withWaitingReviewAndHarnesses({ codex: [GOOD_REPLY] }, async () => {
      const form = await openWaitingAnswer();

      expect((await within(form).findByRole("button", { name: /^Mock/ })).textContent).toBe("Mock with Codex");
    });
  }, 30_000);

  it("fills whole_diff, Looks fine. and {\"ok\":true} on Paste text for changes_requested mocked with claude", async () => {
    await withWaitingReviewAndHarnesses({ claude: [GOOD_REPLY] }, async () => {
      const form = await openWaitingAnswer("changes_requested");

      expect(await answerAsMocked(form)).toEqual({
        mode: "whole_diff",
        feedback: "Looks fine.",
        evidenceText: '{"ok":true}',
        status: "Mocked by Claude: the format is checked, the content is made up.",
      });
    });
  }, 30_000);

  it("mocks and checks approved, the first outcome the reviewer reports, when no outcome is chosen", async () => {
    await withWaitingReviewAndHarnesses({ claude: [GOOD_REPLY] }, async () => {
      const form = await openWaitingAnswer();

      await userEvent.click(await within(form).findByRole("button", { name: "Mock with Claude" }));
      await within(form).findByRole("status");

      expect(within(form).getByRole("radio", { name: "approved" })).toHaveProperty("checked", true);
    });
  }, 30_000);

  it("fills whole_diff and {\"ok\":true} on Paste text under Not read by the next station for approved mocked with claude", async () => {
    await withWaitingReviewAndHarnesses({ claude: [GOOD_REPLY] }, async () => {
      const form = await openWaitingAnswer("approved");
      await userEvent.click(await within(form).findByRole("button", { name: "Mock with Claude" }));
      await within(form).findByRole("status");

      const others = within(form).getByRole("group", { name: "Not read by the next station" });

      expect({
        mode: within(others).getByRole<HTMLSelectElement>("combobox", { name: "review_mode" }).value,
        onPaste: within(others).queryByRole("radio", { name: "Paste text", checked: true }) !== null,
        evidenceText: within(others).getByRole<HTMLTextAreaElement>("textbox", { name: "evidence" }).value,
      }).toEqual({ mode: "whole_diff", onPaste: true, evidenceText: '{"ok":true}' });
    });
  }, 30_000);

  it("reads Mocking… and disables the button while claude has not answered", async () => {
    await withWaitingReviewAndSlowClaude(async ({ release }) => {
      const form = await openWaitingAnswer("changes_requested");

      await userEvent.click(await within(form).findByRole("button", { name: "Mock with Claude" }));

      await waitFor(() => {
        const button = mockButtonOf(form);
        expect({ label: button.textContent, disabled: button.hasAttribute("disabled") }).toEqual({ label: "Mocking…", disabled: true });
      });
      release();
    });
  }, 30_000);
});
