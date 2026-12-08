// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import { closeStudios } from "./app-page.fixtures";
import { openStartScreen } from "./test-run-page.fixtures";

afterEach(closeStudios);

describe("App test locally start screen", () => {
  it("lists draft-writer answered by claude, model claude-sonnet-5-5, on this machine and reviewer by you in the Stations table of review-loop", async () => {
    await openStartScreen();
    const table = await screen.findByRole("table", { name: "Stations" });

    const stations = within(table)
      .getAllByRole("row")
      .filter((row) => within(row).queryAllByRole("cell").length > 0)
      .map((row) => {
        const [station, answeredBy] = within(row)
          .getAllByRole("cell")
          .map((cell) => cell.textContent);

        return { station, answeredBy };
      });

    expect(stations).toEqual([
      { station: "draft-writer", answeredBy: "claude, model claude-sonnet-5-5, on this machine" },
      { station: "reviewer", answeredBy: "you (form or curl)" },
    ]);
  });
});
