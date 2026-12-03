// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import { closeStudios } from "./app-page.fixtures";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { findWaitingReview, startReviewLoop, withScratchWorkspace } from "./test-run-page.fixtures";

afterEach(closeStudios);

describe("App test run status", () => {
  it("shows waiting as a status pill in the header of the title review-loop test run while 002-review-1 waits", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();

      const header = screen.getByRole("heading", { level: 1, name: "review-loop test run" }).closest("header");

      expect(header && within(header).queryByRole("status")?.textContent).toEqual("waiting");
    });
  });

  it("tones the status pill wait while 002-review-1 waits", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();

      const header = screen.getByRole("heading", { level: 1, name: "review-loop test run" }).closest("header");
      const pill = header && within(header).queryByRole("status");

      expect({ text: pill?.textContent, tone: pill?.getAttribute("data-tone") }).toEqual({ text: "waiting", tone: "wait" });
    });
  });

  it("puts the Open run folder button in the top bar beside the breadcrumbs, not inside them, while 002-review-1 waits", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();

      const trail = screen.getByRole("navigation", { name: "Breadcrumbs" });
      const topBar = trail.parentElement;

      expect({
        onPage: screen.getAllByRole("button", { name: "Open run folder" }).length,
        inBar: topBar && within(topBar).queryAllByRole("button", { name: "Open run folder" }).length,
        headingsInBar: topBar && within(topBar).queryAllByRole("heading").length,
        inTrail: within(trail).queryAllByRole("button", { name: "Open run folder" }).length,
      }).toEqual({ onPage: 1, inBar: 1, headingsInBar: 0, inTrail: 0 });
    });
  });

  it("puts the Cancel button in the header beside the status pill, as the only Cancel on the page, while 002-review-1 waits", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();

      const header = screen.getByRole("heading", { level: 1, name: "review-loop test run" }).closest("header");

      expect({
        onPage: screen.getAllByRole("button", { name: "Cancel" }).length,
        inHeader: header && within(header).queryAllByRole("button", { name: "Cancel" }).length,
      }).toEqual({ onPage: 1, inHeader: 1 });
    });
  });
});
