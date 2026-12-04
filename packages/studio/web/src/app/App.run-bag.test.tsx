// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { closeStudios } from "./app-page.fixtures";
import { bagRowsOf, findWaitingReview, startReviewLoop, withScratchWorkspace } from "./test-run-page.fixtures";

afterEach(closeStudios);

describe("App test locally, run screen's Bag", () => {
  it("lists topic from start and draft from 001-write-1 in the Bag table while 002-review-1 waits", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      const table = await screen.findByRole("table", { name: "Bag" });

      const bag = bagRowsOf(table);

      expect(bag).toEqual([
        { name: "topic", kind: "value", value: "tides", by: "start" },
        { name: "draft", kind: "file", value: expect.stringMatching(/visits\/001-write-1\/outputs\/draft\.md$/), by: "001-write-1" },
      ]);
    });
  }, 20_000);

  it("shows topic https://example.com/tides in the Bag as a link that opens in a new tab", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace, undefined, "https://example.com/tides");
      await findWaitingReview();
      const table = await screen.findByRole("table", { name: "Bag" });

      const link = within(table).getByRole("link", { name: "https://example.com/tides (opens in a new tab)" });

      expect({ href: link.getAttribute("href"), target: link.getAttribute("target"), rel: link.getAttribute("rel") }).toEqual({
        href: "https://example.com/tides",
        target: "_blank",
        rel: "noopener noreferrer",
      });
    });
  }, 20_000);
});
