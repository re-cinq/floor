// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { CellProducedFile } from "@protocol";
import { StudioConnection } from "@/socket/studio-connection";
import CellProduced from "./CellProduced";

async function renderProduced(files: CellProducedFile[]): Promise<HTMLElement | null> {
  const studio = new StudioConnection({ socket: "ws://unused", token: "unused" });

  studio.experimentProduced = () => Promise.resolve({ files });
  render(<CellProduced studio={studio} experimentId="alpha" cell={{ task: "t-1", arm: "claude-haiku-5-5", replicate: 1 }} />);

  return files.length === 0 ? screen.queryByRole("region", { name: "Produced" }) : screen.findByRole("region", { name: "Produced" });
}

describe("CellProduced", () => {
  it("shows draft.md and its text for a text file of 13 bytes", async () => {
    const produced = await renderProduced([{ path: "draft.md", found: true, size: 13, text: "# Retry notes" }]);

    expect(produced?.textContent).toEqual("Produceddraft.md# Retry notes");
  });

  it("shows only 'logo.png: 2048 bytes' for a file whose text is not shown", async () => {
    const produced = await renderProduced([{ path: "logo.png", found: true, size: 2048 }]);

    expect(produced?.textContent).toEqual("Producedlogo.png: 2048 bytes");
  });

  it("shows 'draft.md: not written' for a file the cell did not write", async () => {
    const produced = await renderProduced([{ path: "draft.md", found: false }]);

    expect(produced?.textContent).toEqual("Produceddraft.md: not written");
  });

  it("shows no section for a station that produces no file", async () => {
    expect(await renderProduced([])).toBeNull();
  });

  it("shows no section when the request is refused, and none after the cell is closed", async () => {
    const studio = new StudioConnection({ socket: "ws://unused", token: "unused" });

    studio.experimentProduced = () => Promise.reject(new Error("refused"));
    const view = render(<CellProduced studio={studio} experimentId="alpha" cell={{ task: "t-1", arm: "claude-haiku-5-5", replicate: 1 }} />);

    await act(async () => undefined);
    view.unmount();

    expect(screen.queryByRole("region", { name: "Produced" })).toBeNull();
  });
});
