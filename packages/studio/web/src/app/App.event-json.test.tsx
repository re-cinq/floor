// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { closeStudios } from "./app-page.fixtures";
import { startServiceLine, withScratchWorkspace as withServiceWorkspace } from "./service-run-page.fixtures";
import { findWaitingReview, startReviewLoop, withScratchWorkspace } from "./test-run-page.fixtures";

afterEach(closeStudios);

describe("App waiting visit answer tabs", () => {
  it("offers Fields and Event JSON tabs on the answer of 001-build-1", async () => {
    await withServiceWorkspace(async (workspace) => {
      await startServiceLine(workspace);
      const inspector = await screen.findByRole("complementary", { name: "Visit 1, build" });
      const cameOut = within(inspector).getByRole("region", { name: "What came out" });

      expect(within(cameOut).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Fields", "Event JSON"]);
    });
  }, 20_000);

  it("offers no Event JSON tab on the answer of 002-review-1", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      const inspector = await screen.findByRole("complementary", { name: "Visit 2, review" });

      expect(within(inspector).queryByRole("tab", { name: "Event JSON" })).toBeNull();
    });
  }, 20_000);
});
