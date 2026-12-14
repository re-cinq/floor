// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { collectionView } from "../../../src/backend/collection-view";
import { StudioConnection, type ExperimentListings } from "@/socket/studio-connection";
import { EXPERIMENTS_COLLECTION } from "./experiments-acceptance.fixtures";
import { nodeView } from "./inspector.fixtures";
import StationPanel, { type StationExperiments } from "./StationPanel";

const draftNode = nodeView({ id: "draft", station: "draft", kind: "agent", description: "Writes the draft." });

function experimentsOf(listings: ExperimentListings, problem?: string): StationExperiments {
  return {
    studio: new StudioConnection({ socket: "ws://unused", token: "unused" }),
    collection: collectionView(EXPERIMENTS_COLLECTION, { hostKeys: [], groups: [] }),
    line: "review-loop",
    listings,
    problem,
    onOpen: () => undefined,
    onCreated: () => undefined,
  };
}

async function openMenuRows(): Promise<(string | null)[]> {
  await userEvent.click(screen.getByRole("button", { name: /^Experiments/ }));

  return screen.getAllByRole("menuitem").map((row) => row.textContent);
}

describe("StationPanel experiments", () => {
  it("lists zeta and alpha, both with no cell, as alpha then zeta", async () => {
    render(
      <StationPanel
        node={draftNode}
        experiments={experimentsOf([
          { id: "zeta", line: "review-loop", station: "draft" },
          { id: "alpha", line: "review-loop", station: "draft" },
        ])}
      />,
    );

    expect(await openMenuRows()).toEqual(["alpha · no runs · –", "zeta · no runs · –"]);
  });

  it("counts 2 and lists the experiment with no cell as no runs without a chip after the dated one", async () => {
    render(
      <StationPanel
        node={draftNode}
        experiments={experimentsOf([
          { id: "never-run", line: "review-loop", station: "draft" },
          { id: "ran", line: "review-loop", station: "draft", state: "current", latest_at: "2026-12-05T12:00:00.000Z", best_arm: "claude-sonnet-5-5" },
        ])}
      />,
    );

    const rows = await openMenuRows();

    expect({ button: screen.getByRole("button", { name: /^Experiments/ }).textContent, rows }).toEqual({
      button: "Experiments · 2",
      rows: [expect.stringMatching(/^ran · .+ · claude-sonnet-5-5 · current$/), "never-run · no runs · –"],
    });
  });

  it("shows a latest_at of yesterday as given and leaves the chip out when the experiment has no state", async () => {
    render(<StationPanel node={draftNode} experiments={experimentsOf([{ id: "custom-date", line: "review-loop", station: "draft", latest_at: "yesterday" }])} />);

    expect(await openMenuRows()).toEqual(["custom-date · yesterday · –"]);
  });

  it("shows no Experiments control on an agent station when no line is passed", () => {
    render(<StationPanel node={draftNode} />);

    expect(screen.queryByRole("button", { name: /^(Experiments|New experiment)/ })).toBeNull();
  });

  it("shows the reason experiments unreadable in an alert at the top of the Station panel when the experiment list is refused", () => {
    const { container } = render(<StationPanel node={draftNode} experiments={experimentsOf([], "experiments unreadable")} />);
    const first = container.firstElementChild;

    expect({ role: first?.getAttribute("role"), text: first?.textContent }).toEqual({ role: "alert", text: "experiments unreadable" });
  });

  it("puts the Experiments button before the description in the Station panel", () => {
    const { container } = render(<StationPanel node={draftNode} experiments={experimentsOf([{ id: "ran", line: "review-loop", station: "draft", state: "current" }])} />);

    expect(container.firstElementChild?.textContent).toBe("Experiments · 1");
  });
});
