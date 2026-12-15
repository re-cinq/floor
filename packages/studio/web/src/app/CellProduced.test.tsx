// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import CellProduced from "./CellProduced";
import type { StudioConnection } from "@/socket/studio-connection";

const cell = { task: "t", arm: "a", replicate: 1 };

const produced = [
  { path: "draft.md", found: true, text: "# Retry notes", size: 13 },
  { path: "a.png", found: true, binary: true, size: 12 },
  { path: "b.md", found: false },
];

async function producedRegion() {
  render(<CellProduced studio={studioReading()} experimentId="e" cell={cell} />);

  return (await screen.findByRole("region", { name: "Produced" })).textContent;
}

function studioReading() {
  return { experimentProduced: () => Promise.resolve({ produced }) } as unknown as StudioConnection;
}

describe("CellProduced", () => {
  afterEach(cleanup);

  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#produced-files
  it("shows a text file as its contents", async () => {
    expect(await producedRegion()).toMatch(/draft\.md[\s\S]*# Retry notes/);
  });

  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#produced-files
  it("shows a binary file as its size", async () => {
    expect(await producedRegion()).toMatch(/a\.png[\s\S]*12 bytes/);
  });

  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#produced-files
  it("shows a file the cell did not write as not written", async () => {
    expect(await producedRegion()).toContain("b.md: not written");
  });
});
