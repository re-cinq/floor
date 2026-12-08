// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import WhoAnswersTable from "./WhoAnswersTable";

describe("WhoAnswersTable", () => {
  it("says your worker station:publisher for a worker and claude, its default model, on this machine for an agent with no model", () => {
    render(<WhoAnswersTable rows={[
      { nodeId: "write", stationId: "draft-writer", answeredBy: { kind: "agent", vendor: "claude" } },
      { nodeId: "publish", stationId: "publisher", answeredBy: { kind: "worker", tag: "station:publisher" } },
    ]} />);

    const rows = within(screen.getByRole("table", { name: "Stations" })).getAllByRole("row").slice(1);

    expect(rows.map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent))).toEqual([
      ["draft-writer", "claude, its default model, on this machine"],
      ["publisher", "your worker station:publisher"],
    ]);
  });
});
