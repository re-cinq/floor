// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import CellProduced from "./CellProduced";
import type { StudioConnection } from "@/socket/studio-connection";

const cell = { task: "t", arm: "a", replicate: 1 };

function studioReading(produced: unknown[]) {
  return { experimentProduced: () => Promise.resolve({ produced }) } as unknown as StudioConnection;
}

describe("CellProduced", () => {
  // lore:validates specs/experiments#produced-section
  it("shows each produced file as its text, its size, or not written", async () => {
    render(<CellProduced studio={studioReading([{ path: "draft.md", found: true, text: "# Retry notes", size: 13 }, { path: "a.png", found: true, binary: true, size: 12 }, { path: "b.md", found: false }])} experimentId="e" cell={cell} />);

    const region = await screen.findByRole("region", { name: "Produced" });

    expect(region.textContent).toMatch(/draft\.md[\s\S]*# Retry notes/);
    expect(region.textContent).toMatch(/a\.png[\s\S]*12 bytes/);
    expect(region.textContent).toContain("b.md: not written");
  });
});
