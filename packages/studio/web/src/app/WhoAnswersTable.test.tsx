// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import WhoAnswersTable from "./WhoAnswersTable";

const NOW = Date.parse("2026-12-08T10:00:00.000Z");

function tableRows(): string[][] {
  const rows = within(screen.getByRole("table", { name: "Stations" })).getAllByRole("row").slice(1);

  return rows.map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent));
}

describe("WhoAnswersTable", () => {
  it("says your worker station:publisher: not connected for a worker and claude, its default model, on this machine for an agent with no model", () => {
    render(<WhoAnswersTable now={NOW} workers={[]} rows={[
      { nodeId: "write", stationId: "draft-writer", answeredBy: { kind: "agent", vendor: "claude", launcher: "on this machine" } },
      { nodeId: "publish", stationId: "publisher", answeredBy: { kind: "worker", tag: "station:publisher" } },
    ]} />);

    expect(tableRows()).toEqual([
      ["draft-writer", "claude, its default model, on this machine"],
      ["publisher", "your worker station:publisher: not connected"],
    ]);
  });

  it("says gemini, model gemini-2.5-pro, gemini on a test box for a gemini agent launched by gemini on a test box", () => {
    render(<WhoAnswersTable now={NOW} workers={[]} rows={[
      { nodeId: "write", stationId: "draft-writer", answeredBy: { kind: "agent", vendor: "gemini", model: "gemini-2.5-pro", launcher: "gemini on a test box" } },
    ]} />);

    expect(tableRows()).toEqual([
      ["draft-writer", "gemini, model gemini-2.5-pro, gemini on a test box"],
    ]);
  });

  it("says connected, last claim 2s ago for a claim 2 s old and not connected for no claim or a claim 30 s old", () => {
    render(<WhoAnswersTable
      now={NOW}
      workers={[
        { tag: "station:fetcher", claimedBy: "worker-1", lastClaimAt: "2026-12-08T09:59:58.000Z" },
        { tag: "station:stale", claimedBy: "worker-2", lastClaimAt: "2026-12-08T09:59:30.000Z" },
      ]}
      rows={[
        { nodeId: "fetch", stationId: "fetcher", answeredBy: { kind: "worker", tag: "station:fetcher" } },
        { nodeId: "stale", stationId: "stale", answeredBy: { kind: "worker", tag: "station:stale" } },
        { nodeId: "silent", stationId: "silent", answeredBy: { kind: "worker", tag: "station:silent" } },
      ]}
    />);

    expect(tableRows()).toEqual([
      ["fetcher", "your worker station:fetcher: connected, last claim 2s ago"],
      ["stale", "your worker station:stale: not connected"],
      ["silent", "your worker station:silent: not connected"],
    ]);
  });
});
