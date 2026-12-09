// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import { WRITES_DRAFT } from "../../../src/backend/fake-agents.fixtures";
import { closeStudios } from "./app-page.fixtures";
import { cellsOf, findWaitingReview, startReviewLoop, withScratchWorkspace as withFakeAgentWorkspace } from "./test-run-page.fixtures";
import { startServiceLine, withScratchWorkspace as withEmptyWorkspace } from "./service-run-page.fixtures";

afterEach(closeStudios);

describe("App test locally, run screen's visits table", () => {
  it("reads you (form or curl) under Who answers for the human 002-review-1", async () => {
    await withFakeAgentWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      const review = await findWaitingReview();
      const table = review.closest("table")!;
      const headers = within(table).getAllByRole("columnheader").map((header) => header.textContent);
      const column = headers.indexOf("Who answers");

      expect({
        hasColumn: column >= 0,
        cell: cellsOf(review)[column],
      }).toEqual({ hasColumn: true, cell: "you (form or curl)" });
    });
  }, 20_000);

  it("reads your worker station:builder for the service visit build-1, without the connection state", async () => {
    await withEmptyWorkspace(async (workspace) => {
      await startServiceLine(workspace);
      const buildRow = await screen.findByRole("row", { name: /build/ });

      expect(cellsOf(buildRow).at(-1)).toEqual("your worker station:builder");
    });
  }, 20_000);
});
