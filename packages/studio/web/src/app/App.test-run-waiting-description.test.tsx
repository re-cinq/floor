// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { closeStudios } from "./app-page.fixtures";
import { findWaitingReview, startReviewLoop, withScratchWorkspace } from "./test-run-page.fixtures";

afterEach(closeStudios);

describe("App test run waiting for you", () => {
  it("describes the waiting visit 002-review-1 by the review station's description, not the write station's", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();

      const section = await screen.findByRole("region", {
        name: "002-review-1",
        description: "A person reads the draft and approves it or asks for changes.",
      });

      expect(section).toBeTruthy();
    });
  }, 20_000);
});
